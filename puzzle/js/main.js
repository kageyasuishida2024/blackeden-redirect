import { App } from './app.js';

const app = new App(document.getElementById('app'));
window.__app = app; // デバッグ用
app.boot();
