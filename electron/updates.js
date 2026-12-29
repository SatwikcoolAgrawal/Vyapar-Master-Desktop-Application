const REPOSITORY = 'SatwikcoolAgrawal/VanikKosh';
const RELEASE_PAGE = `https://github.com/${REPOSITORY}/releases/latest`;
const LATEST_RELEASE = `https://api.github.com/repos/${REPOSITORY}/releases/latest`;
const DAY_MS = 24 * 60 * 60 * 1000;
const INSTALL_FAILED = 'The update was not installed. Try again, or download it from the release page.';

const compare = (a, b) => a.localeCompare(b, 'en', { numeric: true });

function isNewer(latest, current) {
  const [base, preRelease] = current.split('-');
  return compare(latest, base) > 0 || (latest === base && Boolean(preRelease));
}

async function latestVersion() {
  const response = await fetch(LATEST_RELEASE, { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`GitHub returned an error (${response.status})`);
  const { tag_name: tag } = await response.json();
  const [, version] = /^v(\d+\.\d+\.\d+)$/.exec(tag) ?? [];
  if (!version) throw new Error('The latest release has no usable version');
  return version;
}

// Without an updater the app only tells the user, because macOS does not let an unsigned app replace itself.
function createUpdates({ version, config, fromStore = false, updater, prepare, reopen, openExternal }) {
  // The Microsoft Store updates its own copy of the app, so that copy never looks for one.
  let current = { state: fromStore ? 'store' : 'none' };
  let failure = null;

  if (updater) {
    updater.autoInstallOnAppQuit = false;
    // The updater would otherwise send a random id of this computer with each request.
    updater.requestHeaders = { 'x-user-staging-id': 'none' };
    updater.on('update-downloaded', (update) => {
      current = { state: 'ready', version: update.version };
    });
    updater.on('error', (error) => {
      failure = error;
    });
  }

  async function check() {
    // A second download would remove the file that the user may be about to install.
    if (current.state !== 'none' || config.getPublic().updateCheck === 'off') return;
    try {
      if (updater) {
        const found = await updater.checkForUpdates();
        await found?.downloadPromise;
        return;
      }
      const latest = await latestVersion();
      if (isNewer(latest, version)) current = { state: 'available', version: latest };
    } catch (error) {
      console.error('Update check failed:', error.message);
    }
  }

  function start() {
    check();
    setInterval(check, DAY_MS).unref();
  }

  async function install() {
    if (current.state !== 'ready') throw new Error('There is no update to install');
    if (!(await prepare())) return;
    failure = null;
    updater.quitAndInstall(true, true);
    if (!failure) return;
    console.error('Update failed:', failure.message);
    current = { ...current, error: INSTALL_FAILED };
    reopen();
  }

  return { start, check, install, status: () => current, openPage: () => openExternal(RELEASE_PAGE) };
}

module.exports = { createUpdates };
