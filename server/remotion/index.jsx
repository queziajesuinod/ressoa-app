import { registerRoot } from 'remotion';
import { RemotionRoot } from './Root';

// Entry do projeto Remotion (bundlado pelo @remotion/bundler, independente do webpack do app).
registerRoot(RemotionRoot);
