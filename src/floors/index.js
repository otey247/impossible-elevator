import * as lobby from './lobby.js';
import * as forest from './forest.js';
import * as deep from './deep.js';
import * as flats from './flats.js';
import * as orbit from './orbit.js';
import * as library from './library.js';
import * as polar from './polar.js';
import * as abandoned from './abandoned.js';

// Order = elevator travel order (by level)
export const FLOOR_MODULES = [abandoned, lobby, forest, deep, flats, orbit, library, polar];
