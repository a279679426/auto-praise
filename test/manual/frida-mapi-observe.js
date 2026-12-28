// 只读诊断：不修改请求、返回值、证书校验或发布行为。
'use strict';
const PREFIX = 'CODEX_MAPI ';
function emit(value) { console.log(PREFIX + JSON.stringify(value)); }
function pathOf(value) {
  return String(value || '').replace(/^https?:\/\/[^/]+/, '').split('?')[0].slice(0, 180);
}
function relevant(path) { return /\/ugcwrite\/|\/review\/|checkuserforbidden/.test(path); }
function safeMessage(value) {
  const text = String(value || '');
  if (text.length > 300 || /[{}\[\]]|token|cookie|authorization|password/i.test(text)) return '<错误正文已略>';
  return text.replace(/https?:\/\/[^\s]+/g, '<URL>')
    .replace(/\b\d{8,}\b/g, '<编号>')
    .replace(/\b[a-f0-9]{16,}\b/gi, '<标识>');
}
function errorSummary(value) {
  let obj;
  try { obj = JSON.parse(String(value)); } catch (_) { return {}; }
  const result = { codes: {}, phrases: [] };
  const phrases = ['未登录', '登录失效', '请先登录', '网络', '超时', '证书', '参数', '不存在', '系统繁忙', '安全验证', '访问频繁', '设备异常'];
  function walk(v, depth) {
    if (!v || typeof v !== 'object' || depth > 5) return;
    for (const [k, child] of Object.entries(v)) {
      if (/^(errCode|errorCode|statusCode|code|status)$/.test(k) && typeof child === 'number') result.codes[k] = child;
      if (['errMsg', 'message', 'title', 'errorMessage'].includes(k) && typeof child === 'string') {
        for (const phrase of phrases) if (child.includes(phrase) && !result.phrases.includes(phrase)) result.phrases.push(phrase);
      }
      if (child && typeof child === 'object') walk(child, depth + 1);
    }
  }
  walk(obj, 0);
  return result;
}
function scoresFrom(value) {
  let text = String(value || '');
  if (!text.includes('ugc_score_module') || text.length > 10000000) return;
  let obj;
  try { obj = JSON.parse(text.split('#$%*')[0]); } catch (_) { return; }
  const scores = [];
  function walk(v) {
    if (!v || typeof v !== 'object') return;
    if (v.sectionClass === 'ugc_score_module' || v.sectionKey === 'ugc_score_module') {
      for (const item of (v.score || [])) {
        if (typeof item.scoreName === 'string' && item.scoreName.length <= 80) scores.push({ scoreName: item.scoreName, value: item.value });
      }
    }
    for (const child of Object.values(v)) if (child && typeof child === 'object') walk(child);
  }
  walk(obj);
  if (scores.length) emit({ event: 'scoreConfig', scores });
}
if (typeof Java === 'undefined') {
  emit({ event: 'unavailable', javaBridge: false });
} else {
  Java.perform(function () {
    const M = Java.use('com.dianping.picasso.commonbridge.MapiModule');
    for (const methodName of ['fetchV2', 'innerFetch', 'callBackFail', 'onRequestFailed', 'onRequestFinish', 'resolveJSONData', 'resolveData']) {
      if (!M[methodName]) continue;
      for (const method of M[methodName].overloads) {
        method.implementation = function () {
          const args = Array.from(arguments);
          let path = '';
          if (methodName === 'fetchV2' || methodName === 'innerFetch') {
            path = pathOf(args[0].optString('url'));
            if (relevant(path)) emit({ event: methodName, path });
          } else if (methodName === 'callBackFail') {
            path = pathOf(args[1]);
            if (relevant(path)) emit({ event: 'failure', path, ...errorSummary(args[2]) });
          } else if (methodName === 'onRequestFailed' || methodName === 'onRequestFinish') {
            path = pathOf(args[1]);
            if (relevant(path)) {
              const entry = { event: methodName, path };
              if (methodName === 'onRequestFailed' && args[0]) {
                try {
                  const message = args[0].message();
                  if (message) {
                    // 已通过 APK 指令确认 i=errCode、h=flag、e=title、f=errMsg。
                    entry.codes = { errCode: message.i.value, flag: message.h.value };
                    entry.phrases = errorSummary(JSON.stringify({ errMsg: String(message.f.value || ''), title: String(message.e.value || '') })).phrases;
                    const errorText = String(message.f.value || '');
                    entry.safeMessage = safeMessage(errorText);
                    entry.safeTitle = safeMessage(message.e.value);
                    entry.networkErrors = ['UnknownHostException', 'SSLHandshakeException', 'SocketTimeoutException', 'ConnectException', 'Connection refused', 'timeout', 'Unable to resolve host', 'Network is unreachable', 'No route to host'].filter(word => errorText.includes(word));
                  }
                } catch (_) { entry.errorMetadataUnavailable = true; }
                try {
                  const http = Java.cast(args[0], Java.use('com.dianping.dataservice.http.c'));
                  entry.httpStatus = http.statusCode();
                  entry.headerNames = [];
                  entry.publicHeaders = {};
                  const headers = http.headers();
                  if (headers) for (let index = 0; index < Math.min(headers.size(), 80); index++) {
                    const header = Java.cast(headers.get(index), Java.use('com.dianping.apache.http.a'));
                    const name = String(header.getName()).toLowerCase();
                    if (/^[a-z0-9_-]{1,64}$/.test(name)) entry.headerNames.push(name);
                    if (['server', 'content-type', 'x-forbid-reason', 'x-forbid-code'].includes(name)) entry.publicHeaders[name] = safeMessage(header.getValue());
                  }
                } catch (_) { entry.httpStatusUnavailable = true; }
                try {
                  const response = Java.cast(args[0], Java.use('com.dianping.dataservice.mapi.g'));
                  const bytes = response.c();
                  entry.responseBytes = bytes ? bytes.length : 0;
                  if (bytes && bytes.length <= 100000) {
                    const body = String(Java.use('java.lang.String').$new(bytes, 'UTF-8'));
                    entry.bodyMarkers = ['Forbidden', 'Access Denied', 'nginx', 'envoy', 'captcha', 'risk', 'signature', 'appid', '403', '安全验证', '访问受限'].filter(word => body.includes(word));
                    entry.htmlResponse = /<!doctype html|<html/i.test(body);
                  }
                } catch (_) { entry.bodyMetadataUnavailable = true; }
              }
              emit(entry);
            }
          }
          const result = method.apply(this, args);
          if (methodName === 'resolveData' || methodName === 'resolveJSONData') scoresFrom(result);
          return result;
        };
      }
    }
    emit({ event: 'ready', javaBridge: true });
  });
}
