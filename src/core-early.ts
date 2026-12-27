// This head entry never reads Host settings or starts a document/session.
// Its only dependency is the same pinned public loader the UI consumes.
import {startRootCoreLoad} from './core-module-loading.js';
if (window.parent !== window && ['/ai/live/', '/ai/editor/'].includes(location.pathname))
  startRootCoreLoad();
