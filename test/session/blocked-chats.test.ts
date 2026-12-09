import { describe, expect, it } from 'vitest';
import { MutedChats } from '../../packages/backend-services/src/session/muted-chats';

/**
The blocked half of the session memory: one authoritative seed per session,
then folds from the engine's own echoes and from profile reads.
*/
describe('MutedChats blocked memory', () => {
  it('starts unseeded and unblocked', () => {
    const chats = new MutedChats();
    expect(chats.needsBlockedSeed()).toBe(true);
    expect(chats.isBlocked(7)).toBe(false);
  });

  it('seeds from the blocked list and stops asking', () => {
    const chats = new MutedChats();
    chats.seedBlocked([7, 9]);
    expect(chats.needsBlockedSeed()).toBe(false);
    expect(chats.isBlocked(7)).toBe(true);
    expect(chats.isBlocked(9)).toBe(true);
    expect(chats.isBlocked(8)).toBe(false);
  });

  it('folds blocked echoes in both directions', () => {
    const chats = new MutedChats();
    chats.fold({ type: 'blocked', chatId: 7, blocked: true });
    expect(chats.isBlocked(7)).toBe(true);
    chats.fold({ type: 'blocked', chatId: 7, blocked: false });
    expect(chats.isBlocked(7)).toBe(false);
    chats.fold({ type: 'muted', chatId: 7, muted: true });
    expect(chats.isBlocked(7)).toBe(false);
    expect(chats.isMuted(7)).toBe(true);
  });

  it('learns from a profile read', () => {
    const chats = new MutedChats();
    chats.seed('getProfile', { profile: { id: 7, blocked: true } });
    expect(chats.isBlocked(7)).toBe(true);
    chats.seed('getProfile', { profile: { id: 7, blocked: false } });
    expect(chats.isBlocked(7)).toBe(false);
  });

  it('forgets everything on sign-out, seed included', () => {
    const chats = new MutedChats();
    chats.seedBlocked([7]);
    chats.clear();
    expect(chats.isBlocked(7)).toBe(false);
    expect(chats.needsBlockedSeed()).toBe(true);
  });
});
