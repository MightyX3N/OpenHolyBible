// The OpenHolyBible server runs inside the app (Node.js for Mobile Apps). When it is listening, open it.
// Bundled with Capacitor's own JavaScript (see stage.js), which gives the page the Node.js plugin.
import { Capacitor } from '@capacitor/core';
import { Nodejs } from '@capawesome/capacitor-nodejs';

const msg = document.getElementById('msg');
let opened = false;
function open(info) {
  if (opened || !info || !info.port) return;
  opened = true;
  location.replace(`http://127.0.0.1:${info.port}/app/open?k=${encodeURIComponent(info.key)}`);
}
if (!Capacitor.isNativePlatform()) {
  msg.textContent = 'This page only works inside the OpenHolyBible app.';
} else {
  Nodejs.addListener('message', (e) => {
    if (e.eventName === 'server') open(e.args && e.args[0]);
    if (e.eventName === 'failed') msg.textContent = `OpenHolyBible could not start: ${(e.args && e.args[0]) || ''}`;
  });
  const ask = () => Nodejs.send({ eventName: 'where', args: [] }).catch(() => {});
  Nodejs.addListener('ready', ask);
  Nodejs.isReady().then((r) => { if (r.ready) ask(); }).catch(() => {});
  // the first start unpacks the app, which takes a little while
  setTimeout(() => { if (!opened) msg.textContent = 'Getting ready for the first time…'; }, 2500);
  setInterval(() => { if (!opened) ask(); }, 1500);
}
