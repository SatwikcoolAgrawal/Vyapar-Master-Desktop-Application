// Where questions go when they leave this computer, or null when they stay.
export function remoteServer({ aiProvider, aiUrl, aiModel }) {
  if (aiProvider !== 'server' || !aiUrl || !aiModel) return null;
  const { hostname, host } = new URL(aiUrl);
  const isLocal = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(hostname);
  if (!isLocal) return `${aiModel} at ${host}`;
  // Ollama passes "-cloud" models on to its own servers even though the address is local.
  return /[:-]cloud$/.test(aiModel) ? `the cloud model ${aiModel}` : null;
}
