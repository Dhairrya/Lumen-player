# Builds src/index.html from the website version (../index.html): removes Spotify login/search, adds the now-playing bridge.
import sys
src=sys.argv[1];dst=sys.argv[2]
s=open(src).read()
def rep(a,b):
    global s
    assert s.count(a)==1,a[:70];s=s.replace(a,b)
rep("</style>","\n.search,#liked,#logout{display:none!important}\nbody{-webkit-app-region:no-drag}\n.left .card{margin-top:28px}\n</style>")
rep('<div id="title">Search a song to begin</div>','<div id="title">Open Spotify and play a song</div>')
a=s.index("/* ---------- boot */") if "/* ---------- boot */" in s else s.index("/* ---------- boot ---------- */")
b=s.index("</script>",a)
BOOT='''/* ---------- boot (desktop app: follows the Spotify app) ---------- */
(function(){
  initExtras();
  const B=window.lumen;
  if(!B){$('title').textContent='Open this inside the Lumen app';return}
  $('artist').textContent='Lumen shows whatever Spotify is playing';
  player={activateElement(){},disconnect(){},
    togglePlay(){B.control('playpause')},nextTrack(){B.control('next')},previousTrack(){B.control('prev')},
    seekTo(ms){B.control('seek',Math.round(ms))}};
  let idle=0;
  B.onNowPlaying(np=>{
    if(!np||!np.title){if(++idle===3&&S.track){S.pos=curPos();S.stamp=performance.now();S.paused=true;$('ppi').innerHTML='<path d="M8 5v14l11-7z"/>';$('cover').className='paused'}return}
    idle=0;
    const t={id:np.id,name:np.title,artists:[{name:np.artist||''}],album:{name:np.album||'',images:np.art?[{url:np.art}]:[]},duration_ms:np.dur||0};
    const pos=np.pos+(np.playing?Date.now()-np.at:0);
    // only re-sync when something changed or the clocks drifted, so playback stays smooth between polls
    if(!S.track||S.track.id!==t.id||S.paused!==!np.playing||Math.abs(curPos()-pos)>350)
      onState({track_window:{current_track:t},position:pos,paused:!np.playing,duration:np.dur});
  });
})();
'''
s=s[:a]+BOOT+s[b:]
open(dst,'w').write(s)
print('ok',len(s))
