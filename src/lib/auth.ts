/**
 * 认证（INTERFACE §6.4）：OAuth Device Flow / PAT 备用 / 会话恢复 / 退出清除。
 * token 仅写入安全存储键 sc.v1.session；日志与返回值均不输出 token 明文。
 */
import { appError, err, ok, type AppError, type Result } from './errors';
import { tLib } from './i18n';
import { fetchCurrentUser, fetchDeviceCode, pollAccessToken } from './github';
import { ENV_CLIENT_ID } from './platform';
import {
  clearAccountData,
  loadProfile,
  loadSession,
  loadSettings,
  saveProfile,
  saveSession,
} from './storage';
import type { AppSettings, AuthSession, DeviceCode, TokenType, UserProfile } from './types';

export const DEFAULT_SCOPE = 'read:user';
export const PAT_RE = /^[A-Za-z0-9_]{20,255}$/;

export interface EffectiveClientId {
  clientId: string;
  source: 'settings' | 'env' | 'none';
}

/**
 * 解析优先级：settings.clientId（去空白非空）> 构建注入 VITE_GITHUB_CLIENT_ID（非空）> none。
 * 第二参数默认 ENV_CLIENT_ID，仅为测试注入方便（生产调用方只传 settings）。
 */
export function effectiveClientId(
  settings: Pick<AppSettings, 'clientId'>,
  envClientId: string = ENV_CLIENT_ID,
): EffectiveClientId {
  const fromSettings = typeof settings?.clientId === 'string' ? settings.clientId.trim() : '';
  if (fromSettings !== '') return { clientId: fromSettings, source: 'settings' };
  const fromEnv = typeof envClientId === 'string' ? envClientId.trim() : '';
  if (fromEnv !== '') return { clientId: fromEnv, source: 'env' };
  return { clientId: '', source: 'none' };
}

export interface SignInResult {
  session: AuthSession;
  profile: UserProfile;
}

export interface DeviceFlowHandlers {
  onCode: (code: DeviceCode) => void;
  onStatus?: (status: 'waiting' | 'slow_down') => void;
  signal?: AbortSignal;
}

/** 可被 AbortSignal 立即打断的 sleep；返回 'aborted' 表示被取消（不抛异常）。 */
function abortableSleep(ms: number, signal?: AbortSignal): Promise<'slept' | 'aborted'> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve('aborted');
      return;
    }
    const delay = Number.isFinite(ms) && ms > 0 ? ms : 0;
    let done = false;
    const finish = (v: 'slept' | 'aborted'): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve(v);
    };
    const onAbort = (): void => finish('aborted');
    const timer = setTimeout(() => finish('slept'), delay);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function cancelled(): AppError {
  return appError('CANCELLED');
}

/** 内部：保存会话与 profile；若本机存在其他账号的旧数据（profile 不同）→ 先清除账号数据。 */
async function commitSignIn(
  token: string,
  tokenType: TokenType,
  scope: string | null,
  profile: UserProfile,
): Promise<Result<SignInResult>> {
  const existingProfile = await loadProfile();
  if (existingProfile && existingProfile.githubUserId !== profile.githubUserId) {
    await clearAccountData();
  }
  const session: AuthSession = {
    token,
    tokenType,
    scope,
    obtainedAt: new Date().toISOString(),
    login: profile.login,
    githubUserId: profile.githubUserId,
  };
  const savedSession = await saveSession(session);
  if (!savedSession.ok) return err(appError('STORAGE_ERROR'));
  const savedProfile = await saveProfile(profile);
  if (!savedProfile.ok) return err(appError('STORAGE_ERROR'));
  return ok({ session, profile });
}

/**
 * Device Flow 登录（主路径）：
 * fetchDeviceCode → onCode → 按 interval 轮询 pollAccessToken（pending 继续 / slow_down 调间隔 /
 * expired → AUTH_EXPIRED / denied → AUTH_DENIED / 网络错误最多重试 3 次）→ fetchCurrentUser → commitSignIn。
 */
export async function signInWithDeviceFlow(handlers: DeviceFlowHandlers): Promise<Result<SignInResult>> {
  try {
    const signal = handlers.signal;
    const settings = await loadSettings();
    const { clientId } = effectiveClientId(settings);
    if (clientId === '') {
      return err(appError('NO_CLIENT_ID', { message: tLib('common.auth.noClientIdInSettings') }));
    }
    const codeRes = await fetchDeviceCode(clientId, DEFAULT_SCOPE, signal);
    if (!codeRes.ok) return err(codeRes.error);
    const code = codeRes.data;
    if (signal?.aborted) return err(cancelled());

    try {
      handlers.onCode(code);
    } catch {
      /* 回调异常不影响流程 */
    }

    let intervalMs = (code.interval > 0 ? code.interval : 5) * 1000;
    const deadline = Date.now() + (code.expiresIn > 0 ? code.expiresIn : 900) * 1000;
    let networkFailures = 0;

    let accessToken = '';
    let scope: string | null = null;

    for (;;) {
      const slept = await abortableSleep(intervalMs, signal);
      if (slept === 'aborted' || signal?.aborted) return err(cancelled());
      if (Date.now() >= deadline) return err(appError('AUTH_EXPIRED'));

      const poll = await pollAccessToken(clientId, code.deviceCode, signal);
      if (!poll.ok) {
        const e = poll.error;
        if (e.code === 'CANCELLED') return err(cancelled());
        if (e.code === 'NETWORK_ERROR' || e.code === 'TIMEOUT') {
          networkFailures += 1;
          if (networkFailures > 3) return err(e);
          continue; // 回到循环顶部重新等待 intervalMs 再轮询
        }
        return err(e);
      }
      const v = poll.data;
      if (v.state === 'pending') {
        try {
          handlers.onStatus?.('waiting');
        } catch {
          /* ignore */
        }
        continue;
      }
      if (v.state === 'slow_down') {
        intervalMs = (v.interval > 0 ? v.interval : intervalMs / 1000 + 5) * 1000;
        try {
          handlers.onStatus?.('slow_down');
        } catch {
          /* ignore */
        }
        continue;
      }
      if (v.state === 'expired') return err(appError('AUTH_EXPIRED'));
      if (v.state === 'denied') return err(appError('AUTH_DENIED'));
      accessToken = v.accessToken;
      scope = v.scope;
      break;
    }

    const userRes = await fetchCurrentUser(accessToken, signal);
    if (!userRes.ok) {
      if (userRes.error.code === 'UNAUTHORIZED') {
        return err(
          appError('UNAUTHORIZED', {
            message: tLib('common.auth.userInfoFailed'),
            status: userRes.error.status,
          }),
        );
      }
      return err(userRes.error);
    }
    return commitSignIn(accessToken, 'oauth', scope, userRes.data);
  } catch {
    return err(appError('UNKNOWN'));
  }
}

/** 备用登录：PAT。先本地格式校验（PAT_RE），再 GET /user 校验。 */
export async function signInWithPat(pat: string, signal?: AbortSignal): Promise<Result<SignInResult>> {
  try {
    const trimmed = typeof pat === 'string' ? pat.trim() : '';
    if (!PAT_RE.test(trimmed)) {
      return err(appError('VALIDATION_ERROR', { message: tLib('common.auth.invalidPatFormat') }));
    }
    const userRes = await fetchCurrentUser(trimmed, signal);
    if (!userRes.ok) {
      if (userRes.error.code === 'UNAUTHORIZED') {
        return err(
          appError('UNAUTHORIZED', { message: tLib('common.auth.invalidPat'), status: userRes.error.status }),
        );
      }
      return err(userRes.error);
    }
    return commitSignIn(trimmed, 'pat', null, userRes.data);
  } catch {
    return err(appError('UNKNOWN'));
  }
}

export type RestoreOutcome =
  | { state: 'signed_in'; session: AuthSession; profile: UserProfile }
  | { state: 'signed_out' }
  | { state: 'expired'; error: AppError } // 已清除账号数据
  | { state: 'offline'; session: AuthSession; profile: UserProfile | null; error: AppError };

/** 启动/回前台复验会话；永不 reject。 */
export async function restoreSession(): Promise<RestoreOutcome> {
  try {
    const session = await loadSession();
    if (!session) return { state: 'signed_out' };
    const cached = await loadProfile();
    const res = await fetchCurrentUser(session.token);

    if (res.ok) {
      const profile = res.data;
      if (cached && (cached.githubUserId !== profile.githubUserId || cached.login !== profile.login)) {
        // 极端情况：本机 token 被替换成另一个账号 → 清旧账号数据
        await clearAccountData();
      }
      await saveProfile(profile);
      let nextSession = session;
      if (session.githubUserId !== profile.githubUserId || session.login !== profile.login) {
        nextSession = { ...session, login: profile.login, githubUserId: profile.githubUserId };
        await saveSession(nextSession);
      }
      return { state: 'signed_in', session: nextSession, profile };
    }

    const e = res.error;
    if (e.code === 'UNAUTHORIZED') {
      await clearAccountData();
      return { state: 'expired', error: e };
    }
    // NETWORK_ERROR / TIMEOUT / FORBIDDEN / 限流等：不视为过期，保留数据离线可用
    return { state: 'offline', session, profile: cached, error: e };
  } catch {
    return { state: 'signed_out' };
  }
}

/** 退出并清除：clearAccountData()（settings 保留）。 */
export async function signOutAndClear(): Promise<Result<void>> {
  try {
    return await clearAccountData();
  } catch {
    return err(appError('STORAGE_ERROR'));
  }
}
