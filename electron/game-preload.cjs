// The game window's one line to the app: the title's "Join server" / "Change server" button opens the connect window
// (main.cjs). `home`: this page is the app's own home (its page host, no game server behind it: --gl-home names it).
const { contextBridge, ipcRenderer } = require('electron');
const homeArg = process.argv.find((a) => a.startsWith('--gl-home='));
contextBridge.exposeInMainWorld('gridlineApp', {
  home: !!homeArg && location.origin === homeArg.slice('--gl-home='.length),
  joinServer: () => ipcRenderer.invoke('gl:open-connect'),
  playLocal: (musicAt) => ipcRenderer.invoke('gl:play-local', musicAt),
  // the player's profile, the app's for every server (main.cjs profile): its public key, and signatures of what a
  // server asks it to sign (the page never sees the key)
  profile: { pid: ipcRenderer.sendSync('gl:profile-key'), sign: (msg) => ipcRenderer.invoke('gl:profile-sign', msg) },
});
