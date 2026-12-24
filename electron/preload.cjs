/**
 * starCheck · Electron preload（INTERFACE §7.1）
 * 仅通过 contextBridge 暴露最小桥接口 window.starcheck；renderer 不接触 Node / ipcRenderer 原件。
 * 与 electron/main.cjs 的 IPC 通道一一对应；channel 名固定，不得改名。
 */
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const CH = {
  appInfo: 'starcheck:app-info',
  openExternal: 'starcheck:open-external',
  http: 'starcheck:http',
  httpAbort: 'starcheck:http-abort',
  secureGet: 'starcheck:secure-get',
  secureSet: 'starcheck:secure-set',
  secureRemove: 'starcheck:secure-remove',
};

/** 统一包装：主进程异常/通道缺失 → { ok:false, error } 而不是 reject 到 renderer。 */
async function invoke(channel, ...args) {
  try {
    const res = await ipcRenderer.invoke(channel, ...args);
    if (res && typeof res === 'object' && typeof res.ok === 'boolean') return res;
    return { ok: false, error: { code: 'PLATFORM_ERROR', message: '主进程返回了无法识别的结果' } };
  } catch (e) {
    return { ok: false, error: { code: 'PLATFORM_ERROR', message: e instanceof Error ? e.message : 'IPC 调用失败' } };
  }
}

const bridge = Object.freeze({
  isElectron: true,
  appInfo() {
    return invoke(CH.appInfo);
  },
  openExternal(url) {
    return invoke(CH.openExternal, typeof url === 'string' ? url : '');
  },
  http(req) {
    // 仅透传白名单字段，避免把 AbortSignal 等不可序列化对象带入 IPC
    const payload =
      req && typeof req === 'object'
        ? {
            requestId: req.requestId,
            url: req.url,
            method: req.method,
            headers: req.headers,
            body: req.body === undefined ? null : req.body,
            timeoutMs: req.timeoutMs,
          }
        : null;
    return invoke(CH.http, payload);
  },
  httpAbort(requestId) {
    try {
      ipcRenderer.send(CH.httpAbort, typeof requestId === 'string' ? requestId : '');
    } catch {
      /* ignore */
    }
  },
  secureGet(key) {
    return invoke(CH.secureGet, typeof key === 'string' ? key : '');
  },
  secureSet(key, value) {
    return invoke(CH.secureSet, typeof key === 'string' ? key : '', typeof value === 'string' ? value : '');
  },
  secureRemove(key) {
    return invoke(CH.secureRemove, typeof key === 'string' ? key : '');
  },
});

contextBridge.exposeInMainWorld('starcheck', bridge);
