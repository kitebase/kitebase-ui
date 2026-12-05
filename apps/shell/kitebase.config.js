/**
 * What this client is: the generic shell — project-agnostic, it hosts Chrome
 * and plugin-contributed UI and can be pointed at any app-instance.
 *
 * It is the only client with `overridable`, so it accepts another backend:
 *   KITEBASE_APP=<name> pnpm --filter shell dev          an app of this workspace
 *   KITEBASE_APP_ROOT=/path/to/app pnpm --filter shell dev   an app anywhere else
 * A custom client would refuse that, being bound to one backend by definition.
 *
 * Its dev port follows the backend's, 3000 below: devtest on 8300 is served
 * on 5300, an app on 8401 on 5401.
 */
import { resolveApp } from '../../apps.config.js';

export default resolveApp({ app: 'devtest', overridable: true });
