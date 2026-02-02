// Multiplayer client handler using Supabase Realtime
// Drop-in replacement for your existing multiplayer.js

const SUPABASE_URL = 'https://lhnfhdbfzjpvaodqvnzb.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxobmZoZGJmempwdmFvZHF2bnpiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzAwNjM2MTUsImV4cCI6MjA4NTYzOTYxNX0.YARlLK2DZWfFPzyqJ47XgDrP81xeHuWayKwHplnMqgw';

const multiplayer = {
    enabled: false,
    supabase: null,
    channel: null,
    roomCode: null,
    playerId: null,
    playerName: null,
    isHost: false,
    players: new Map(),
    lastUpdateSent: 0,
    updateInterval: 50,
    roomId: null
};

// Initialize Supabase client
async function initSupabase() {
    if (multiplayer.supabase) return multiplayer.supabase;
    
    const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2');
    multiplayer.supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    return multiplayer.supabase;
}

// Generate unique player ID
function generatePlayerId() {
    return 'player_' + Date.now() + '_' + Math.random().toString(36).substring(2, 9);
}

// Generate room code
function generateRoomCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let result = '';
    for (let i = 0; i < 6; i++) {
        result += chars[Math.floor(Math.random() * chars.length)];
    }
    return result;
}

// Create multiplayer room
async function createMultiplayerRoom(difficulty) {
    multiplayer.enabled = true;
    multiplayer.playerId = generatePlayerId();
    multiplayer.playerName = prompt('Enter your name:', 'Player') || 'Player';
    multiplayer.isHost = true;
    multiplayer.roomCode = generateRoomCode();

    try {
        const supabase = await initSupabase();
        
        // Create room in database
        const { data: room, error: roomError } = await supabase
            .from('game_rooms')
            .insert({
                room_code: multiplayer.roomCode,
                difficulty: difficulty,
                host_id: multiplayer.playerId,
                status: 'waiting'
            })
            .select()
            .single();

        if (roomError) throw roomError;
        multiplayer.roomId = room.id;

        // Add host as player
        await supabase.from('room_players').insert({
            room_id: room.id,
            player_id: multiplayer.playerId,
            player_name: multiplayer.playerName,
            is_host: true
        });

        // Subscribe to room channel
        await subscribeToRoom(room.id);
        showMultiplayerLobby();
        
    } catch (error) {
        console.error('Failed to create room:', error);
        alert('Failed to create room. Please try again.');
        multiplayer.enabled = false;
    }
}

// Join multiplayer room
async function joinMultiplayerRoom(roomCode) {
    multiplayer.enabled = true;
    multiplayer.playerId = generatePlayerId();
    multiplayer.playerName = prompt('Enter your name:', 'Player') || 'Player';
    multiplayer.isHost = false;
    multiplayer.roomCode = roomCode.toUpperCase();

    try {
        const supabase = await initSupabase();
        
        // Find room
        const { data: room, error: roomError } = await supabase
            .from('game_rooms')
            .select('*')
            .eq('room_code', multiplayer.roomCode)
            .single();

        if (roomError || !room) {
            alert('Room not found!');
            multiplayer.enabled = false;
            return;
        }

        multiplayer.roomId = room.id;

        // Add player to room
        await supabase.from('room_players').insert({
            room_id: room.id,
            player_id: multiplayer.playerId,
            player_name: multiplayer.playerName,
            is_host: false
        });

        // Subscribe to room channel
        await subscribeToRoom(room.id);
        
        // Notify others
        multiplayer.channel.send({
            type: 'broadcast',
            event: 'player_joined',
            payload: { playerId: multiplayer.playerId, playerName: multiplayer.playerName }
        });

        showMultiplayerLobby();
        
    } catch (error) {
        console.error('Failed to join room:', error);
        alert('Failed to join room. Please try again.');
        multiplayer.enabled = false;
    }
}

// Subscribe to room channel for realtime updates
async function subscribeToRoom(roomId) {
    const supabase = await initSupabase();
    
    multiplayer.channel = supabase.channel(`room:${roomId}`, {
        config: { broadcast: { self: false } }
    });

    multiplayer.channel
        .on('broadcast', { event: 'player_joined' }, ({ payload }) => {
            addChatMessage('System', `${payload.playerName} joined the game`);
            refreshPlayerList();
        })
        .on('broadcast', { event: 'player_left' }, ({ payload }) => {
            addChatMessage('System', 'A player left the game');
            multiplayer.players.delete(payload.playerId);
            refreshPlayerList();
        })
        .on('broadcast', { event: 'game_started' }, ({ payload }) => {
            startMultiplayerGame(payload.difficulty);
        })
        .on('broadcast', { event: 'player_update' }, ({ payload }) => {
            if (payload.playerId !== multiplayer.playerId) {
                updateOtherPlayer(payload);
            }
        })
        .on('broadcast', { event: 'player_shot' }, ({ payload }) => {
            if (payload.playerId !== multiplayer.playerId) {
                handleOtherPlayerShot(payload);
            }
        })
        .on('broadcast', { event: 'enemies_sync' }, ({ payload }) => {
            if (!multiplayer.isHost) {
                syncEnemies(payload.enemies);
            }
        })
        .on('broadcast', { event: 'chat_message' }, ({ payload }) => {
            addChatMessage(payload.playerName, payload.message);
        })
        .subscribe();
}

// Refresh player list from database
async function refreshPlayerList() {
    const supabase = await initSupabase();
    const { data: players } = await supabase
        .from('room_players')
        .select('*')
        .eq('room_id', multiplayer.roomId);
    
    if (players) {
        updatePlayerList(players.map(p => ({
            id: p.player_id,
            name: p.player_name,
            isHost: p.is_host
        })));
    }
}

// Show multiplayer lobby
function showMultiplayerLobby() {
    document.getElementById('mainMenu').style.display = 'none';
    document.getElementById('multiplayerLobby').style.display = 'flex';
    document.getElementById('lobbyRoomCode').textContent = multiplayer.roomCode;

    if (multiplayer.isHost) {
        document.getElementById('startGameButton').style.display = 'block';
    } else {
        document.getElementById('startGameButton').style.display = 'none';
    }
    
    refreshPlayerList();
}

// Update player list in lobby
function updatePlayerList(players) {
    const list = document.getElementById('lobbyPlayerList');
    list.innerHTML = players.map(p =>
        `<div class="lobby-player ${p.id === multiplayer.playerId ? 'you' : ''}">
            ${p.name} ${p.isHost ? '(Host)' : ''} ${p.id === multiplayer.playerId ? '(You)' : ''}
        </div>`
    ).join('');
}

// Host starts the game
async function hostStartGame() {
    if (!multiplayer.isHost) return;
    
    const supabase = await initSupabase();
    
    // Update room status
    const { data: room } = await supabase
        .from('game_rooms')
        .update({ status: 'playing', started_at: new Date().toISOString() })
        .eq('id', multiplayer.roomId)
        .select()
        .single();

    // Broadcast game start
    multiplayer.channel.send({
        type: 'broadcast',
        event: 'game_started',
        payload: { difficulty: room.difficulty }
    });

    startMultiplayerGame(room.difficulty);
}

// Start multiplayer game
function startMultiplayerGame(difficulty) {
    document.getElementById('multiplayerLobby').style.display = 'none';
    document.getElementById('gameContainer').style.display = 'flex';
    document.getElementById('multiplayerUI').style.display = 'block';

    game.difficulty = difficulty;
    const modifier = DIFFICULTY_MODIFIERS[difficulty];
    document.getElementById('difficultyDisplay').textContent = modifier.displayName;

    game.player.health = modifier.oneHPMode ? 1 : 100;
    game.player.maxHealth = modifier.oneHPMode ? 1 : 100;
    game.player.level = 1;
    game.player.score = 0;
    game.player.money = 0;
    game.player.hasKey = false;
    game.player.weapons = [{ ...weaponTypes.melee }, { ...weaponTypes.pistol }];
    game.player.currentWeaponIndex = 1;
    game.player.speed = 5;
    game.player.gear = {
        helmet: null,
        vest: null,
        gloves: null,
        bag: null,
        shoes: null,
        ammoType: null
    };

    generateDungeon();
    updateUI();
    game.paused = false;
}

// Send player update
function sendPlayerUpdate() {
    if (!multiplayer.enabled || !multiplayer.channel) return;

    const now = Date.now();
    if (now - multiplayer.lastUpdateSent < multiplayer.updateInterval) return;
    multiplayer.lastUpdateSent = now;

    multiplayer.channel.send({
        type: 'broadcast',
        event: 'player_update',
        payload: {
            playerId: multiplayer.playerId,
            x: game.player.x,
            y: game.player.y,
            angle: game.player.angle,
            health: game.player.health,
            currentWeapon: game.player.weapons[game.player.currentWeaponIndex]?.name
        }
    });

    // Also update database for persistence
    updatePlayerInDatabase();
}

// Update player in database
async function updatePlayerInDatabase() {
    if (!multiplayer.roomId) return;
    
    const supabase = await initSupabase();
    await supabase
        .from('room_players')
        .update({
            x: game.player.x,
            y: game.player.y,
            angle: game.player.angle,
            health: game.player.health,
            current_weapon: game.player.weapons[game.player.currentWeaponIndex]?.name,
            last_seen: new Date().toISOString()
        })
        .eq('room_id', multiplayer.roomId)
        .eq('player_id', multiplayer.playerId);
}

// Send shoot event
function sendShootEvent(bullet) {
    if (!multiplayer.enabled || !multiplayer.channel) return;

    multiplayer.channel.send({
        type: 'broadcast',
        event: 'player_shot',
        payload: {
            playerId: multiplayer.playerId,
            bullet: {
                x: bullet.x,
                y: bullet.y,
                vx: bullet.vx,
                vy: bullet.vy,
                damage: bullet.damage,
                color: bullet.color,
                size: bullet.size
            }
        }
    });
}

// Update other player's position
function updateOtherPlayer(data) {
    multiplayer.players.set(data.playerId, {
        x: data.x,
        y: data.y,
        angle: data.angle,
        health: data.health,
        currentWeapon: data.currentWeapon,
        lastUpdate: Date.now()
    });
}

// Handle other player shooting
function handleOtherPlayerShot(data) {
    const bullet = data.bullet;
    game.bullets.push({
        x: bullet.x,
        y: bullet.y,
        vx: bullet.vx,
        vy: bullet.vy,
        damage: bullet.damage,
        color: bullet.color || '#888',
        size: bullet.size || 4,
        isOtherPlayer: true
    });
}

// Sync enemies (for non-host players)
function syncEnemies(enemies) {
    if (multiplayer.isHost) return;
    game.enemies = enemies;
}

// Send enemy updates (host only)
function sendEnemyUpdate() {
    if (!multiplayer.enabled || !multiplayer.isHost || !multiplayer.channel) return;

    multiplayer.channel.send({
        type: 'broadcast',
        event: 'enemies_sync',
        payload: {
            enemies: game.enemies.map(e => ({
                x: e.x,
                y: e.y,
                health: e.health,
                type: e.type,
                size: e.size,
                color: e.color
            }))
        }
    });
}

// Add chat message
function addChatMessage(playerName, message) {
    const chatBox = document.getElementById('chatMessages');
    if (!chatBox) return;
    
    const messageEl = document.createElement('div');
    messageEl.className = 'chat-message';
    messageEl.innerHTML = `<strong>${playerName}:</strong> ${message}`;
    chatBox.appendChild(messageEl);
    chatBox.scrollTop = chatBox.scrollHeight;
}

// Send chat message
function sendChatMessage() {
    const input = document.getElementById('chatInput');
    const message = input.value.trim();

    if (message && multiplayer.enabled && multiplayer.channel) {
        multiplayer.channel.send({
            type: 'broadcast',
            event: 'chat_message',
            payload: {
                playerId: multiplayer.playerId,
                playerName: multiplayer.playerName,
                message: message
            }
        });

        addChatMessage(multiplayer.playerName, message);
        input.value = '';
    }
}

// Leave multiplayer game
async function leaveMultiplayer() {
    if (multiplayer.channel) {
        multiplayer.channel.send({
            type: 'broadcast',
            event: 'player_left',
            payload: { playerId: multiplayer.playerId }
        });
        multiplayer.channel.unsubscribe();
    }

    // Remove from database
    if (multiplayer.roomId) {
        const supabase = await initSupabase();
        await supabase
            .from('room_players')
            .delete()
            .eq('room_id', multiplayer.roomId)
            .eq('player_id', multiplayer.playerId);
        
        // If host leaves, delete the room
        if (multiplayer.isHost) {
            await supabase
                .from('game_rooms')
                .delete()
                .eq('id', multiplayer.roomId);
        }
    }

    multiplayer.enabled = false;
    multiplayer.roomCode = null;
    multiplayer.playerId = null;
    multiplayer.isHost = false;
    multiplayer.players.clear();
    multiplayer.channel = null;
    multiplayer.roomId = null;

    document.getElementById('multiplayerLobby').style.display = 'none';
    document.getElementById('multiplayerUI').style.display = 'none';
    document.getElementById('mainMenu').style.display = 'flex';
    showMainMenu();
}

// Join room with code from input
function joinRoomWithCode() {
    const roomCode = document.getElementById('roomCodeInput').value.trim();
    if (roomCode) {
        joinMultiplayerRoom(roomCode);
    }
}

console.log('Multiplayer.js loaded - Using Supabase Realtime');
