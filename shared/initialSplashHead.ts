import {
  INBOX_INITIAL_SPLASH_MIN_MS,
  INBOX_SPLASH_FAILSAFE_MS,
  INBOX_SPLASH_FAILSAFE_SEC,
  INBOX_SPLASH_NAV_GLOBAL,
  INBOX_SPLASH_SESSION_NAV_KEY,
  INBOX_SPLASH_SKIP_PWA_RELOAD_KEY,
  INBOX_SPLASH_START_GLOBAL,
  INBOX_PWA_RESET_IN_FLIGHT_KEY,
} from './initialSplash.ts'

/** Shared failsafe keyframes + selectors (injected in `<head>` and spa template). */
export function getInboxSplashFailsafeCss(): string {
  return `
  #__nuxt-loader,
  #nuxt-spa-loading.inbox-spa-splash {
    position: fixed;
    inset: 0;
    z-index: 999999;
    display: flex;
    align-items: center;
    justify-content: center;
    background: #f5f0e8;
    animation: inbox-spa-splash-failsafe var(--inbox-splash-failsafe-ms, ${INBOX_SPLASH_FAILSAFE_SEC}s) linear forwards;
  }
  #__nuxt-loader {
    background: transparent;
    pointer-events: none;
  }
  #__nuxt-loader #nuxt-spa-loading.inbox-spa-splash {
    position: fixed;
    inset: 0;
    pointer-events: auto;
  }
  @keyframes inbox-spa-splash-failsafe {
    0%, 99% {
      opacity: 1;
      visibility: visible;
      pointer-events: auto;
    }
    100% {
      opacity: 0;
      visibility: hidden;
      pointer-events: none;
    }
  }
  .inbox-spa-splash__svg {
    width: clamp(64px, 18vw, 96px);
    height: clamp(64px, 18vw, 96px);
    overflow: visible;
  }
  @media (max-width: 430px) {
    .inbox-spa-splash__svg {
      width: 72px;
      height: 72px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    #__nuxt-loader,
    #nuxt-spa-loading.inbox-spa-splash {
      animation-duration: ${Math.max(2, INBOX_SPLASH_FAILSAFE_SEC - 2)}s;
    }
  }`.trim()
}

/**
 * Runs at the top of `<head>`: navigation-origin deadline + late splash attachment.
 * Must stay tiny and synchronous — no waiting on DOMContentLoaded.
 */
export function getInboxSplashHeadBootstrapScript(): string {
  return `(function () {
  var MIN = ${INBOX_INITIAL_SPLASH_MIN_MS};
  var FAILSAFE = ${INBOX_SPLASH_FAILSAFE_MS};
  var NAV_KEY = '${INBOX_SPLASH_NAV_GLOBAL}';
  var START_KEY = '${INBOX_SPLASH_START_GLOBAL}';
  var SESSION_NAV = '${INBOX_SPLASH_SESSION_NAV_KEY}';
  var SKIP_KEY = '${INBOX_SPLASH_SKIP_PWA_RELOAD_KEY}';
  var PWA_IN_FLIGHT = '${INBOX_PWA_RESET_IN_FLIGHT_KEY}';
  var skipSplash = false;
  try {
    if (sessionStorage.getItem(SKIP_KEY) === '1') {
      skipSplash = true;
      sessionStorage.removeItem(SKIP_KEY);
      sessionStorage.removeItem(PWA_IN_FLIGHT);
    } else if (sessionStorage.getItem(PWA_IN_FLIGHT) === '1') {
      skipSplash = true;
    }
  } catch (e) {}
  function nowMs() {
    return (typeof performance !== 'undefined' && performance.timeOrigin && performance.now)
      ? performance.timeOrigin + performance.now()
      : Date.now();
  }
  function storeFirstNav(anchor) {
    try {
      var existing = sessionStorage.getItem(SESSION_NAV);
      if (!existing) sessionStorage.setItem(SESSION_NAV, String(anchor));
    } catch (e) {}
  }
  function readFirstNav() {
    try {
      var stored = sessionStorage.getItem(SESSION_NAV);
      if (stored) {
        var n = Number(stored);
        if (!isNaN(n) && n > 0) {
          if (typeof performance !== 'undefined' && performance.timeOrigin > n + 50) {
            skipSplash = true;
          }
          return n;
        }
      }
    } catch (e) {}
    var nav = (typeof performance !== 'undefined' && performance.timeOrigin)
      ? performance.timeOrigin
      : Date.now() - (performance && performance.now ? performance.now() : 0);
    storeFirstNav(nav);
    return nav;
  }
  var nav = readFirstNav();
  try {
    window[NAV_KEY] = nav;
    window[START_KEY] = nav;
  } catch (e) {}
  function roots() {
    var out = [];
    var loader = document.getElementById('__nuxt-loader');
    var splash = document.getElementById('nuxt-spa-loading');
    if (loader) out.push(loader);
    if (splash && splash !== loader) out.push(splash);
    return out;
  }
  function neutralize(el) {
    if (!el || el.dataset.inboxSplashNeutralized) return;
    el.dataset.inboxSplashNeutralized = '1';
    el.style.setProperty('pointer-events', 'none', 'important');
    el.style.setProperty('visibility', 'hidden', 'important');
    el.style.setProperty('opacity', '0', 'important');
  }
  function neutralizeAll() {
    roots().forEach(neutralize);
  }
  function wireRemove(el) {
    if (!el || el.dataset.inboxSplashPatched) return;
    el.dataset.inboxSplashPatched = '1';
    var orig = el.remove.bind(el);
    el.remove = function () {
      var wait = Math.max(0, MIN - (nowMs() - nav));
      if (wait <= 0) orig();
      else setTimeout(orig, wait);
    };
  }
  function syncSplashTiming(el) {
    if (!el || el.dataset.inboxSplashTimed) return;
    el.dataset.inboxSplashTimed = '1';
    if (skipSplash) {
      neutralize(el);
      wireRemove(document.getElementById('__nuxt-loader') || el);
      return;
    }
    var deadline = nav + FAILSAFE;
    var remaining = Math.max(0, deadline - nowMs());
    el.style.setProperty('--inbox-splash-failsafe-ms', remaining + 'ms');
    el.style.animation = 'inbox-spa-splash-failsafe ' + remaining + 'ms linear forwards';
    wireRemove(document.getElementById('__nuxt-loader') || el);
    if (remaining <= 0) neutralize(el);
  }
  function onMaybeSplash(node) {
    if (!node || node.nodeType !== 1) return;
    var el = node;
    if (el.id === 'nuxt-spa-loading' || el.id === '__nuxt-loader') syncSplashTiming(el);
    if (el.querySelector) {
      var splash = el.querySelector('#nuxt-spa-loading');
      var loader = el.querySelector('#__nuxt-loader');
      if (loader) syncSplashTiming(loader);
      if (splash) syncSplashTiming(splash);
    }
  }
  if (skipSplash) neutralizeAll();
  var deadline = nav + FAILSAFE;
  setTimeout(function () { neutralizeAll(); }, Math.max(0, deadline - nowMs()));
  roots().forEach(syncSplashTiming);
  try {
    new MutationObserver(function (records) {
      for (var i = 0; i < records.length; i++) {
        var r = records[i];
        for (var j = 0; j < r.addedNodes.length; j++) onMaybeSplash(r.addedNodes[j]);
      }
    }).observe(document.documentElement, { childList: true, subtree: true });
  } catch (e) {}
})();`
}

/** PWA cache bust — preserves first-nav anchor and skips splash on the forced reload. */
export function getInboxPwaResetHeadScript(pwaVersion: string): string {
  return `(function(){try{var v='${pwaVersion}';var k='inbox-sw-reset';var SESSION_NAV='${INBOX_SPLASH_SESSION_NAV_KEY}';var SKIP='${INBOX_SPLASH_SKIP_PWA_RELOAD_KEY}';var IN_FLIGHT='${INBOX_PWA_RESET_IN_FLIGHT_KEY}';var anchor=(typeof performance!=='undefined'&&performance.timeOrigin)?performance.timeOrigin:(Date.now()-(performance&&performance.now?performance.now():0));try{var existing=sessionStorage.getItem(SESSION_NAV);if(!existing)sessionStorage.setItem(SESSION_NAV,String(anchor));}catch(e){}if(localStorage.getItem(k)===v)return;try{sessionStorage.setItem(IN_FLIGHT,'1');sessionStorage.setItem(SKIP,'1');}catch(e){}localStorage.setItem(k,v);var reload=function(){location.reload()};var purge=function(){if(!('caches' in window))return Promise.resolve();return caches.keys().then(function(keys){return Promise.all(keys.map(function(key){return caches.delete(key)}))})};if('serviceWorker' in navigator){navigator.serviceWorker.getRegistrations().then(function(regs){return Promise.all(regs.map(function(reg){return reg.unregister()}))}).then(purge).then(reload).catch(reload)}else{purge().then(reload).catch(reload)}}catch(e){}})();`
}

export function getInboxSplashHeadTags(): { style: string; script: string } {
  return {
    style: getInboxSplashFailsafeCss(),
    script: getInboxSplashHeadBootstrapScript(),
  }
}