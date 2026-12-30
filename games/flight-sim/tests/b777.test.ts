import { MISSIONS } from '../play/missions';
import { prove } from './prove';

for (const m of Object.values(MISSIONS)) if (m.jets) prove(m.id, 'b777');
