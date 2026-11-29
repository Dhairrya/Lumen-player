// Lumen desktop: reads what Spotify's desktop app is playing and hands it to the visual page.
// No Spotify login or developer account is involved — the audio is played by the Spotify app itself.
const {app,BrowserWindow,ipcMain,shell}=require('electron');
const {execFile,spawn}=require('child_process');
const fs=require('fs'),os=require('os'),path=require('path');
const isMac=process.platform==='darwin',isWin=process.platform==='win32';
let win=null,winState=null;

/* ---------- macOS: AppleScript ---------- */
const MAC_READ=`if application "Spotify" is running then
 tell application "Spotify"
  if player state is stopped then return "stopped"
  set t to current track
  set sp to (ASCII character 31)
  set art to ""
  try
   set art to artwork url of t
  end try
  return (player state as text) & sp & (id of t) & sp & (name of t) & sp & (artist of t) & sp & (album of t) & sp & (duration of t) & sp & (round ((player position) * 1000)) & sp & art
 end tell
else
 return "off"
end if`;
const osa=(...lines)=>new Promise((res,rej)=>execFile('osascript',lines.flatMap(l=>['-e',l]),{timeout:4000},(e,o)=>e?rej(e):res(String(o).trim())));
async function readMac(){
  const t0=Date.now(),out=await osa(...MAC_READ.split('\n'));
  if(out==='off'||out==='stopped'||!out)return null;
  const p=out.split('\u001f');if(p.length<7)return null;
  return {id:p[1],title:p[2],artist:p[3],album:p[4],dur:+p[5],pos:+p[6]+(Date.now()-t0)/2,playing:p[0]==='playing',art:p[7]||'',at:Date.now()};
}
const MAC_CMD={playpause:'playpause',next:'next track',prev:'previous track'};
function macControl(cmd,arg){
  if(cmd==='seek')return osa('tell application "Spotify" to set player position to ('+(+arg||0)+' / 1000)').catch(()=>{});
  if(MAC_CMD[cmd])return osa('tell application "Spotify" to '+MAC_CMD[cmd]).catch(()=>{});
}

/* ---------- Windows: system media session (the same thing the volume flyout shows) ---------- */
const PS_HEAD=`
$ErrorActionPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask=([System.WindowsRuntimeSystemExtensions].GetMethods()|Where-Object{$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'})[0]
function Await($op,$type){$t=$asTask.MakeGenericMethod($type);$n=$t.Invoke($null,@($op));$n.Wait(-1)|Out-Null;$n.Result}
$null=[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime]
$null=[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties,Windows.Media.Control,ContentType=WindowsRuntime]
$mgr=Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
function Spot{foreach($s in $mgr.GetSessions()){if($s.SourceAppUserModelId -like '*Spotify*'){return $s}}}
`;
const PS_LOOP=PS_HEAD+`
while($true){
  $s=Spot
  if($s){
    $p=Await ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
    $tl=$s.GetTimelineProperties();$pb=$s.GetPlaybackInfo()
    $playing=($pb.PlaybackStatus.ToString() -eq 'Playing')
    $pos=$tl.Position.TotalMilliseconds
    if($playing){$pos+=([DateTimeOffset]::UtcNow-$tl.LastUpdatedTime).TotalMilliseconds}
    [Console]::Out.WriteLine((@{title=$p.Title;artist=$p.Artist;album=$p.AlbumTitle;dur=($tl.EndTime.TotalMilliseconds-$tl.StartTime.TotalMilliseconds);pos=$pos;playing=$playing}|ConvertTo-Json -Compress))
  }else{[Console]::Out.WriteLine('off')}
  Start-Sleep -Milliseconds 700
}`;
const PS_CMD=PS_HEAD+`
$s=Spot
if($s){switch($args[0]){
 'playpause'{$null=Await ($s.TryTogglePlayPauseAsync()) ([bool])}
 'next'{$null=Await ($s.TrySkipNextAsync()) ([bool])}
 'prev'{$null=Await ($s.TrySkipPreviousAsync()) ([bool])}
 'seek'{$null=Await ($s.TryChangePlaybackPositionAsync([long]([double]$args[1]*10000))) ([bool])}
}}`;
let psLast=null,psProc=null;
function startWin(){
  const f=path.join(os.tmpdir(),'lumen-np.ps1');fs.writeFileSync(f,'﻿'+PS_LOOP);
  psProc=spawn('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',f],{windowsHide:true});
  let buf='';
  psProc.stdout.on('data',d=>{buf+=d;let i;while((i=buf.indexOf('\n'))>=0){const l=buf.slice(0,i).trim();buf=buf.slice(i+1);
    if(!l||l==='off'){psLast=null;continue}
    try{const j=JSON.parse(l);psLast={id:(j.artist+'|'+j.title),title:j.title,artist:j.artist,album:j.album,dur:j.dur,pos:j.pos,playing:!!j.playing,art:'',at:Date.now()}}catch(e){}}});
  psProc.on('exit',()=>{psProc=null});
}
async function readWin(){return psLast?{...psLast}:null}
function winControl(cmd,arg){
  const f=path.join(os.tmpdir(),'lumen-cmd.ps1');fs.writeFileSync(f,'﻿'+PS_CMD);
  execFile('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',f,cmd,String(arg??'')],{windowsHide:true,timeout:8000},()=>{});
}

/* ---------- cover art (as a data URL so the page can use it freely) ---------- */
const artCache=new Map();
async function toData(url){const r=await fetch(url);if(!r.ok)throw 0;const b=Buffer.from(await r.arrayBuffer());return 'data:'+(r.headers.get('content-type')||'image/jpeg')+';base64,'+b.toString('base64')}
async function findArt(np){
  const key=np.id;if(artCache.has(key))return artCache.get(key);
  let data='';
  try{
    if(np.art)data=await toData(np.art);
    else{ // no artwork from Spotify (Windows) -> public iTunes search, no key needed
      const q=encodeURIComponent((np.artist+' '+np.title).slice(0,120));
      const j=await (await fetch('https://itunes.apple.com/search?media=music&entity=song&limit=1&term='+q)).json();
      const u=j.results?.[0]?.artworkUrl100;if(u)data=await toData(u.replace('100x100bb','1000x1000bb'));
    }
  }catch(e){}
  artCache.set(key,data);if(artCache.size>40)artCache.delete(artCache.keys().next().value);
  return data;
}

/* ---------- loop ---------- */
async function poll(){
  let np=null;
  try{np=isMac?await readMac():isWin?await readWin():null}catch(e){np=null}
  if(np&&/^spotify:ad:/.test(np.id||''))np=null;
  if(np){np.art=await findArt(np)}
  if(win&&!win.isDestroyed())win.webContents.send('np',np);
  setTimeout(poll,isWin?500:900);
}
ipcMain.on('control',(_e,cmd,arg)=>{isMac?macControl(cmd,arg):isWin?winControl(cmd,arg):0});

function createWindow(){
  win=new BrowserWindow({width:1280,height:800,minWidth:760,minHeight:520,backgroundColor:'#07070b',title:'Lumen',autoHideMenuBar:true,
    titleBarStyle:isMac?'hiddenInset':'default',
    webPreferences:{preload:path.join(__dirname,'preload.js'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
  win.loadFile(path.join(__dirname,'index.html'));
  win.webContents.setWindowOpenHandler(({url})=>{shell.openExternal(url);return {action:'deny'}});
  win.on('closed',()=>{win=null});
}
app.whenReady().then(()=>{createWindow();if(isWin)startWin();poll();
  app.on('activate',()=>{if(!BrowserWindow.getAllWindows().length)createWindow()})});
app.on('window-all-closed',()=>{try{psProc?.kill()}catch(e){}app.quit()});
