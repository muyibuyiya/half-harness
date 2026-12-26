// Synthetic project only. Public tests require out-of-band registration.
import { digest, relay } from './server.mjs';
import { mobileAssets } from './web.mjs';
import { loadHost, startBridge, trialOrigin } from './client.mjs';
export { loadHost, trialOrigin };
export async function localBridge(dir, storage, notify, publicTrial = false) {
  const host = await loadHost(dir, storage);
  const server = publicTrial
    ? null
    : await relay({
        port: 17868,
        hosts: new Map([[host.id, digest(host.token)]]),
        assets: await mobileAssets(),
      });
  const origin = server?.origin ?? trialOrigin;
  return startBridge(dir,host,notify,origin,server);
}
