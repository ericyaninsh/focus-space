const { contextBridge, ipcRenderer } = require('electron');

function listen(channel, callback) {
  const listener = (_event, ...args) => callback(...args);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const surface = new URLSearchParams(location.search).get('surface');
if (surface) {
  contextBridge.exposeInMainWorld('focusSpaceCompact', {
    onProjection: callback => {
      const stop = listen('focus-space:projection', value => { if (value) callback(value); });
      ipcRenderer.send('focus-space:subscribe');
      return stop;
    },
    onPreferences: callback => listen('focus-space:preferences', callback),
    onShown: callback => listen('focus-space:shown', callback),
    intent: action => ipcRenderer.send('focus-space:intent', action),
    command: action => ipcRenderer.send('focus-space:command', action),
    resize: height => ipcRenderer.send('focus-space:resize', height),
  });
} else {
  contextBridge.exposeInMainWorld('focusSpaceDesktop', {
    platform: process.platform,
    showNotification: (title, body) => ipcRenderer.send('focus-space:notify', title, body),
    setTaskComposition: active => ipcRenderer.send('focus-space:task-composition', active),
    publish: projection => ipcRenderer.send('focus-space:publish', projection),
    dataFile: (operation, contents) => ipcRenderer.invoke('focus-space:data-file', operation, contents),
    getPreferences: () => ipcRenderer.invoke('focus-space:get-preferences'),
    savePreferences: value => ipcRenderer.invoke('focus-space:save-preferences', value),
    onPreferences: callback => listen('focus-space:preferences', callback),
    onWake: callback => listen('focus-space:wake', callback),
    onVisibility: callback => {
      const stop = listen('focus-space:visibility', callback);
      ipcRenderer.send('focus-space:owner-ready');
      return stop;
    },
    onAction: callback => listen('focus-space:action', callback),
    onSettings: callback => listen('focus-space:settings', callback),
    onTransfer: callback => listen('focus-space:transfer', async (id, operation, payload) => {
      try { ipcRenderer.send('focus-space:transfer-result', id, await callback(operation, payload)); }
      catch { ipcRenderer.send('focus-space:transfer-result', id, false); }
    }),
  });
}
