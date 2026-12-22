// Stops a server a test spawned and waits until it's gone: it still writes its history and profiles as it shuts down,
// so a temporary folder it was given may only be removed after this.
export const stopServer = (proc) => new Promise((res) => {
  if (proc.exitCode !== null || proc.signalCode !== null) return res();
  proc.once('exit', () => res());
  proc.kill('SIGTERM');
});
