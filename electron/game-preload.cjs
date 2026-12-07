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
  profile: {
    key: () => ipcRenderer.sendSync('gl:profile-key'),   // { pid, moves, trusted }
    sign: (msg) => ipcRenderer.invoke('gl:profile-sign', msg),
    // the code itself and changing it: answered only for the app's own pages (main.cjs trusted)
    code: () => ipcRenderer.invoke('gl:profile-code'),
    use: (code) => ipcRenderer.invoke('gl:profile-use', code),
    renew: () => ipcRenderer.invoke('gl:profile-renew'),
  },
  // friends on other servers on the network (main.cjs lanFriends; the app's own pages only), and going to one
  lanFriends: () => ipcRenderer.invoke('gl:lan-friends'),
  goTo: (url) => ipcRenderer.invoke('gl:go', url),
});
