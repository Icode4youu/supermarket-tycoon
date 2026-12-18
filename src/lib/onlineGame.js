import { supabase, requireSupabaseSession } from './supabase';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(length = 6) {
  return Array.from(
    { length },
    () => ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)],
  ).join('');
}

export async function createRoom({ displayName, role, storeTheme }) {
  const userId = await requireSupabaseSession();

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = generateRoomCode();
    const { data: room, error: roomError } = await supabase
      .from('rooms')
      .insert({ code, host_user_id: userId })
      .select()
      .single();

    if (roomError) continue;

    const { data: player, error: playerError } = await supabase
      .from('room_players')
      .insert({
        room_id: room.id,
        user_id: userId,
        display_name: displayName,
        role,
        store_theme: storeTheme,
      })
      .select()
      .single();

    if (playerError) {
      await supabase.from('rooms').delete().eq('id', room.id);
      throw playerError;
    }

    return { room, player, userId, isHost: true };
  }

  throw new Error('Unable to create a unique room code. Please try again.');
}

export async function joinRoom({ roomCode, displayName, role, storeTheme }) {
  const userId = await requireSupabaseSession();
  const code = roomCode.trim().toUpperCase();

  const { data: room, error: roomError } = await supabase
    .from('rooms')
    .select()
    .eq('code', code)
    .single();

  if (roomError) throw new Error('Room not found. Check the room code.');
  if (room.status === 'finished') throw new Error('That room has already finished.');

  const { data: existingPlayer } = await supabase
    .from('room_players')
    .select()
    .eq('room_id', room.id)
    .eq('user_id', userId)
    .maybeSingle();

  if (existingPlayer) {
    return { room, player: existingPlayer, userId, isHost: room.host_user_id === userId };
  }

  const { data: player, error: playerError } = await supabase
    .from('room_players')
    .insert({
      room_id: room.id,
      user_id: userId,
      display_name: displayName,
      role,
      store_theme: storeTheme,
    })
    .select()
    .single();

  if (playerError) throw playerError;
  return { room, player, userId, isHost: room.host_user_id === userId };
}

export async function listRoomPlayers(roomId) {
  const { data, error } = await supabase
    .from('room_players')
    .select()
    .eq('room_id', roomId)
    .order('joined_at', { ascending: true });

  if (error) throw error;
  return data;
}

export function subscribeToRoomPlayers(roomId, onPlayers) {
  const channel = supabase.channel(`room-players-${roomId}`);
  const refresh = async () => onPlayers(await listRoomPlayers(roomId));

  channel
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'room_players', filter: `room_id=eq.${roomId}` },
      refresh,
    )
    .subscribe(async (status) => {
      if (status === 'SUBSCRIBED') await refresh();
    });

  return () => supabase.removeChannel(channel);
}

export function openRoomChannel(roomCode) {
  return supabase.channel(`supermarket-room-${roomCode}`, {
    config: { broadcast: { self: false } },
  });
}

export async function updateRoomState(roomId, patch) {
  const { error } = await supabase.from('rooms').update(patch).eq('id', roomId);
  if (error) throw error;
}

export async function createOrder(order) {
  const { data, error } = await supabase.from('room_orders').insert(order).select().single();
  if (error) throw error;
  return data;
}

export async function leaveRoom(roomId, userId) {
  const { error } = await supabase
    .from('room_players')
    .delete()
    .eq('room_id', roomId)
    .eq('user_id', userId);
  if (error) throw error;
}
