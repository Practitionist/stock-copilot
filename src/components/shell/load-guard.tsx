/**
 * Watches for a script or style of ours that did not arrive. Without it, one failed file left a page that looked
 * ready while its buttons did nothing. It is plain inline script, because the code that would normally handle it
 * may be the very file that is missing. Kept short, and it never reloads by itself: that could lose typed text.
 * The second part remembers Enter pressed in a box that sends on Enter, before the page can act on it. useEarlyInput
 * then sends it, and sets `enterReady` so that this stops listening to the box.
 */
const SCRIPT = `(function(){
var shown=false;
function show(){
  if(shown)return;shown=true;
  function add(){
    var box=document.createElement('div');box.id='load-guard';box.setAttribute('role','alert');
    box.style.cssText='position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:80;display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;max-width:36rem;margin:0 auto;padding:12px 16px;border:1px solid var(--rule-strong);border-radius:8px;background:var(--surface);color:var(--ink);box-shadow:0 8px 24px rgb(0 0 0/.18)';
    var text=document.createElement('span');text.style.cssText='flex:1 1 14rem';text.textContent='Part of this page did not load, so some buttons may not work.';
    var button=document.createElement('button');button.type='button';button.textContent='Reload';
    button.style.cssText='min-height:44px;padding:0 16px;border:0;border-radius:8px;background:var(--pen);color:var(--on-pen);font-weight:600;cursor:pointer';
    button.onclick=function(){location.reload()};
    box.append(text,button);document.body.append(box);
  }
  if(document.readyState==='complete')add();else addEventListener('load',add);
}
addEventListener('error',function(e){
  var t=e.target,url=t&&t!==window&&(t.src||(t.rel==='stylesheet'&&t.href));
  if(url&&String(url).indexOf('/_next/static/')>=0)show();
},true);
addEventListener('unhandledrejection',function(e){
  var r=e.reason;if(r&&(r.name==='ChunkLoadError'||/Loading (CSS )?chunk|Failed to load chunk/i.test(String(r.message))))show();
});
})();
addEventListener('keydown',function(e){
  var t=e.target;
  if(e.key!=='Enter'||e.shiftKey||e.isComposing||!t||!t.hasAttribute||!t.hasAttribute('data-enter-sends'))return;
  for(var n=t;n;n=n.parentElement)if(n.enterReady)return;
  e.preventDefault();t.earlyEnter=t.value;
},true);`;

/** Browsers hide a nonce from scripts once the page is read, so the attribute never matches again in the browser. */
export function LoadGuard({ nonce }: { nonce?: string }) { return <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: SCRIPT }} />; }
