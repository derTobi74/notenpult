const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('npfs',{
  getDir:()=>ipcRenderer.invoke('np:getDir'),
  pickDir:()=>ipcRenderer.invoke('np:pickDir'),
  list:()=>ipcRenderer.invoke('np:list'),
  read:n=>ipcRenderer.invoke('np:read',n),
  write:(n,d)=>ipcRenderer.invoke('np:write',n,d),
  remove:n=>ipcRenderer.invoke('np:remove',n),
  trash:n=>ipcRenderer.invoke('np:trash',n),
  showDir:()=>ipcRenderer.invoke('np:showDir'),
  saveAs:(n,d)=>ipcRenderer.invoke('np:saveAs',n,d),
  waShare:files=>ipcRenderer.invoke('np:waShare',files),
  loadSettings:()=>ipcRenderer.invoke('np:loadSettings'),
  saveSettings:o=>ipcRenderer.invoke('np:saveSettings',o),
  saveSettingsSync:o=>ipcRenderer.sendSync('np:saveSettingsSync',o),
  autoMidi:true
});
