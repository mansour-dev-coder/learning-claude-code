// Watches a WebGL canvas for a lost graphics context. Browsers drop contexts when the GPU is reset, the
// machine sleeps, or too many 3D views are alive at once; the canvas then shows nothing but the page
// behind it. Instead of a silent blank view, the player sees what happened, while three.js waits for the
// browser to restore it, plus a way out (reload: the campaign, with this month's orders, is already saved).
import type * as THREE from 'three';

export interface GlGuard { readonly lost: boolean; dispose(): void }

const CSS = `
.glg { position: absolute; inset: 0; display: grid; place-items: center; z-index: 2; pointer-events: none; padding: 16px; }
.glg .box { pointer-events: auto; max-width: 440px; background: rgba(16,20,30,.92); border: 1px solid rgba(233,196,106,.5); border-radius: 12px; padding: 16px 18px; color: #eef1f6; font: 15px/1.45 "Alegreya Sans", system-ui, sans-serif; display: grid; gap: 10px; }
.glg h4 { margin: 0; font: 700 17px "Alegreya SC", Georgia, serif; color: #e9c46a; }
.glg p { margin: 0; color: #d6dce6; }
.glg .row { display: flex; gap: 8px; flex-wrap: wrap; }
.glg button { font: 600 14px system-ui, sans-serif; color: #eef1f6; background: #9b2a22; border: 1px solid #c2453a; border-radius: 7px; padding: 8px 12px; cursor: pointer; }
`;

export function guardContext(renderer: THREE.WebGLRenderer, host: HTMLElement, what: string, opts: { onLost?(): void; onRestored?(): void } = {}): GlGuard {
  const canvas = renderer.domElement;
  let lost = false;
  let overlay: HTMLElement | null = null;
  let timer = 0;
  let poll = 0;

  const show = () => {
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.className = 'glg';
      overlay.setAttribute('role', 'alert');
      overlay.innerHTML = `<style>${CSS}</style><div class="box"><h4>The ${what} cannot be drawn</h4>
        <p>The browser has taken back this view's graphics context. That can happen when the GPU resets, the computer sleeps, or too many 3D views are open at once. Nothing in your campaign is lost.</p>
        <p class="st">Waiting for the browser to restore it…</p><div class="row" hidden><button type="button">Reload the game</button></div></div>`;
      overlay.querySelector('button')!.onclick = () => location.reload();
      host.append(overlay);
    }
    // only over the view that is actually on screen
    poll = window.setInterval(() => { if (overlay) overlay.hidden = canvas.style.display === 'none' || !canvas.isConnected; }, 300);
    overlay.hidden = canvas.style.display === 'none';
    timer = window.setTimeout(() => {
      if (!overlay) return;
      overlay.querySelector('.st')!.textContent = 'It has not come back by itself. Reloading restores it; your campaign, including this month\'s recorded orders, is saved.';
      (overlay.querySelector('.row') as HTMLElement).hidden = false;
    }, 4000);
  };
  const hide = () => { clearTimeout(timer); clearInterval(poll); overlay?.remove(); overlay = null; };

  const onLost = () => { lost = true; show(); opts.onLost?.(); };
  const onRestored = () => { lost = false; hide(); opts.onRestored?.(); };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);
  // a context that was already gone when we started watching
  if (renderer.getContext().isContextLost()) onLost();
  return {
    get lost() { return lost; },
    dispose() { hide(); canvas.removeEventListener('webglcontextlost', onLost); canvas.removeEventListener('webglcontextrestored', onRestored); },
  };
}
