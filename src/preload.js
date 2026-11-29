const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('lumen',{
  platform:process.platform,
  onNowPlaying:cb=>ipcRenderer.on('np',(_e,d)=>cb(d)),
  control:(cmd,arg)=>ipcRenderer.send('control',cmd,arg)
});
