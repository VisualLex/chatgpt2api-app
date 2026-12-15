/**
 * Programmatic package entry for consumers of the standalone program: the
 * backend manager, the admin route factory and the local stores. The browser
 * management page is the committed web/ build (frontend/ is dev-time only).
 */
export {PlatformBackend, ensureManagedFiles, validatePort, DEFAULT_PORT} from './platform-backend.js';
export {createAdminRoute, ADMIN_ROUTE, ImagePreferencesStore} from './admin-route.js';
export {CredentialVault, parseCredentialLines} from './credential-vault.js';
export {TaskHistory} from './task-history.js';