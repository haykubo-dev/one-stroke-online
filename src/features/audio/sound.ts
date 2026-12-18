import { playerManager } from '../player/playerManager';
import type { PlayerSettings } from '../player/playerTypes';
type Track = 'lounge'|'classic'|'challenge'|'ranking';
type Effect = 'clear'|'personalBest'|'rankUp'|'rankingStart'|'rankingFinish'|'newRecord';
const tracks:Record<Track,string>={lounge:'01_lounge',classic:'02_classic',challenge:'03_challenge',ranking:'04_ranking'};
const effects:Record<Effect,string>={clear:'05_shooting_star',personalBest:'06_personal_best',rankUp:'07_rank_up',rankingStart:'08_ranking_start',rankingFinish:'09_ranking_finish',newRecord:'10_new_record'};
const url=(name:string)=>`${import.meta.env.BASE_URL}audio/${name}.m4a`;
let settings:PlayerSettings|undefined, track:Track='lounge', music:HTMLAudioElement|undefined, ctx:AudioContext|undefined, bus:GainNode|undefined, reverb:ConvolverNode|undefined;
const playing=new Set<HTMLAudioElement>();
function sync(){try{settings=playerManager.get().settings;}catch{return;} if(music){music.volume=settings.bgmVolume;if(!settings.bgmEnabled||document.hidden)music.pause();else if(music.paused)void music.play().catch(()=>{});}if(bus&&ctx)bus.gain.setTargetAtTime(settings.seEnabled&&!document.hidden?settings.seVolume:0,ctx.currentTime,.02);for(const a of playing){a.volume=settings.seVolume;if(!settings.seEnabled||document.hidden){a.pause();playing.delete(a);}}}
function setTrack(next:Track){if(music&&track===next){sync();return;}track=next;if(!music){music=new Audio();music.loop=true;music.preload='auto';}else music.pause();music.src=url(tracks[next]);sync();}
function unlock(){if(!ctx){try{ctx=new AudioContext();bus=ctx.createGain();bus.connect(ctx.destination);reverb=ctx.createConvolver();const b=ctx.createBuffer(2,ctx.sampleRate*2,ctx.sampleRate);for(let c=0;c<2;c++){const a=b.getChannelData(c);for(let i=0;i<a.length;i++)a[i]=(Math.random()*2-1)*Math.pow(1-i/a.length,3.5);}reverb.buffer=b;const wet=ctx.createGain();wet.gain.value=.25;reverb.connect(wet);wet.connect(bus);}catch{}}loadPiano();if(ctx?.state==='suspended')void ctx.resume().catch(()=>{});if(!music)setTrack(track);else if(settings?.bgmEnabled&&!document.hidden&&music.paused)void music.play().catch(()=>{});}
function bell(f:number,delay=0,d=.25,v=.09){if(!ctx||!bus||!settings?.seEnabled||document.hidden)return;const t=ctx.currentTime+delay;[1,2.01,2.76].forEach((r,i)=>{const o=ctx!.createOscillator(),g=ctx!.createGain();o.frequency.value=f*r;g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(v/(1+i*4),t+.009);g.gain.exponentialRampToValueAtTime(.0001,t+d/(1+i*.5));o.connect(g);g.connect(bus!);if(reverb)g.connect(reverb);o.start(t);o.stop(t+d+.02);o.onended=()=>{o.disconnect();g.disconnect();};});}
// Recorded acoustic piano only. No oscillator, synthetic fallback or reverb.
let pianoBuffer:AudioBuffer|undefined;
let pianoLoading=false;
function loadPiano(){
  if(!ctx||pianoBuffer||pianoLoading)return;
  const audio=ctx;pianoLoading=true;
  void fetch(`${import.meta.env.BASE_URL}audio/piano.wav`).then(r=>{
    if(!r.ok)throw Error('Missing piano.wav');return r.arrayBuffer();
  }).then(b=>audio.decodeAudioData(b)).then(b=>{pianoBuffer=b;}).catch(e=>console.warn('Recorded piano unavailable',e)).finally(()=>{pianoLoading=false;});
}
const pianoScale=[0,2,4,7,9,12,14,16,19,21,24];
function piano(progress:number,delay=0,volume=.13){
  if(!ctx||!bus||!settings?.seEnabled||document.hidden||!pianoBuffer)return;
  const source=ctx.createBufferSource(), gain=ctx.createGain();source.buffer=pianoBuffer;
  source.playbackRate.value=2**(pianoScale[Math.min(pianoScale.length-1,Math.max(0,Math.floor(progress)))]/12);
  gain.gain.value=volume/.13*.65;source.connect(gain);gain.connect(bus);
  source.onended=()=>{source.disconnect();gain.disconnect();};source.start(ctx.currentTime+delay);
}
function effect(name:Effect){if(!settings?.seEnabled||document.hidden)return;const a=new Audio(url(effects[name]));a.volume=settings.seVolume;playing.add(a);const cleanup=()=>playing.delete(a);a.onended=cleanup;a.onerror=cleanup;void a.play().catch(cleanup);}
let lastPoint=0;
export const sound={setTrack,effect,sync,init(){setTrack("lounge");sync();document.addEventListener('pointerdown',unlock,{capture:true});document.addEventListener('keydown',unlock,{capture:true});document.addEventListener('visibilitychange',sync);document.addEventListener('click',e=>{const b=(e.target as Element|null)?.closest('button');if(b&&!b.disabled&&!['undo-button','retry-button','hint-button'].includes(b.id))bell(740,0,.11,.045);},true);},start(progress=0){piano(progress,0,.10);},point(progress:number){const now=performance.now();if(now-lastPoint<35)return;lastPoint=now;piano(progress);},undo(progress:number){piano(progress,0,.10);},retry(){lastPoint=0;piano(0,0,.10);},hint(){bell(660);bell(990,.08);},access(){bell(660);bell(990,.09);bell(1320,.17);},portal(){bell(392,0,.5);bell(784,.16,.6);},deadEnd(){bell(196,0,.3,.06);},prism(){[130.81,261.63,392,523.25,659.25,783.99,987.77,1318.51].forEach((f,i)=>bell(f,i*.09,1.4,.055));}};
