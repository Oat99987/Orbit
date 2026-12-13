/**
 * The dashboard renders the same projection as the bot so both stay in sync.
 * Keeping the shape in `@orbit/shared` also means the API can trim the roster
 * without duplicating the cap logic.
 */
export { publicClan } from '@orbit/shared';
