// Every GET resource the shared cache can hold (the public reads, the Settings
// reads, the watchlist, Radar and Google Play extras reads), and every write the mutation saga can run.
import { trackerApi } from './trackerApi';
import { manageReads, manageWrites } from './manageApi';
import { watchReads, watchWrites } from './watchApi';
import { radarReads, radarWrites } from './radarApi';
import { playReads, playWrites } from './playApi';

export const resourceApi = { ...trackerApi, ...manageReads, ...watchReads, ...radarReads, ...playReads };

export type ResourceApi = typeof resourceApi;

export const writeApi = { ...manageWrites, ...watchWrites, ...radarWrites, ...playWrites };

export type WriteApi = typeof writeApi;
