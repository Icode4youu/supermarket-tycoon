import { useCallback, useEffect, useRef, useState } from 'react';
import { isSupabaseConfigured } from './lib/supabase';
import {
  createRoom,
  joinRoom,
  leaveRoom,
  openRoomChannel,
  subscribeToRoomPlayers,
  updateRoomState,
} from './lib/onlineGame';

const STOCK_CAP = 20;
const MAX_STOCK_CAP = 40;
const EXPAND_STEP = 5;

const PRODUCTS = [
  {
    key: 'drinks',
    label: 'Drinks',
    short: 'DR',
    cost: 60,
    price: 120,
    shelf: { left: 19, top: 35 },
    shopper: { left: 23, top: 54 },
  },
  {
    key: 'snacks',
    label: 'Snacks',
    short: 'SN',
    cost: 70,
    price: 140,
    shelf: { left: 46, top: 30 },
    shopper: { left: 48, top: 50 },
  },
  {
    key: 'groceries',
    label: 'Groceries',
    short: 'GR',
    cost: 80,
    price: 170,
    shelf: { left: 73, top: 35 },
    shopper: { left: 71, top: 54 },
  },
];

const PRICE_TIERS = {
  budget: {
    label: 'Budget',
    multiplier: 0.82,
    demand: 0.76,
    walkout: 0.02,
  },
  standard: {
    label: 'Standard',
    multiplier: 1,
    demand: 0.56,
    walkout: 0.07,
  },
  premium: {
    label: 'Premium',
    multiplier: 1.28,
    demand: 0.34,
    walkout: 0.22,
  },
};

const PRICE_ORDER = ['budget', 'standard', 'premium'];

const currency = new Intl.NumberFormat('en-PH', {
  style: 'currency',
  currency: 'PHP',
  maximumFractionDigits: 0,
});

function productByKey(key) {
  return PRODUCTS.find((product) => product.key === key);
}

function createPlayer(id, name, theme, role = 'seller', userId = null) {
  const isSeller = role === 'seller';

  return {
    id,
    name,
    theme,
    role,
    userId,
    cash: isSeller ? 3200 : 2400,
    stockCap: isSeller ? STOCK_CAP : 0,
    expansions: 0,
    stock: isSeller
      ? { drinks: 8, snacks: 8, groceries: 8 }
      : { drinks: 0, snacks: 0, groceries: 0 },
    inventory: { drinks: 0, snacks: 0, groceries: 0 },
    priceTier: 'standard',
    customers: [],
    popups: [],
    revenueToday: 0,
    expensesToday: 0,
    servedToday: 0,
    lostToday: 0,
    endedDay: false,
  };
}

function initialPlayers() {
  return [createPlayer(1, 'Blue Mart', 'blue'), createPlayer(2, 'Red Mart', 'red')];
}

function stockPercentage(player) {
  const totalStock = PRODUCTS.reduce((total, product) => total + player.stock[product.key], 0);
  return Math.round((totalStock / (player.stockCap * PRODUCTS.length)) * 100);
}

function salePrice(player, productKey) {
  return Math.round(
    productByKey(productKey).price * PRICE_TIERS[player.priceTier].multiplier,
  );
}

function supplyCost(units) {
  return PRODUCTS.reduce((total, product) => total + product.cost * (units[product.key] || 0), 0);
}

function expandCost(player) {
  return 900 + player.expansions * 350;
}

function makeCustomer(id) {
  const product = PRODUCTS[Math.floor(Math.random() * PRODUCTS.length)];

  return {
    id,
    productKey: product.key,
    stage: 'enter',
    mood: 'neutral',
    bubble: `Wants ${product.label}`,
    arrivedAt: Date.now(),
    movingUntil: Date.now() + 1050,
    direction: -1,
  };
}

function advanceStore(player, nextCustomerId) {
  if (player.role !== 'seller') return player;

  const tier = PRICE_TIERS[player.priceTier];
  const next = {
    ...player,
    stock: { ...player.stock },
    customers: [...player.customers],
    popups: player.popups.filter((popup) => Date.now() - popup.createdAt < 1600),
  };

  const activeCount = next.customers.filter((customer) => customer.stage !== 'leave').length;

  if (activeCount < 9 && Math.random() < tier.demand) {
    next.customers.push(makeCustomer(nextCustomerId()));
  }

  next.customers = next.customers.flatMap((customer) => {
    if (customer.stage === 'enter') {
      return [
        { ...customer, stage: 'shop', movingUntil: Date.now() + 1050, direction: -1 },
      ];
    }

    if (customer.stage === 'shop') {
      if (next.stock[customer.productKey] <= 0) {
        next.lostToday += 1;
        return [
          {
            ...customer,
            stage: 'leave',
            mood: 'angry',
            bubble: 'Out of stock',
            movingUntil: Date.now() + 1050,
            direction: 1,
          },
        ];
      }

      if (Math.random() < tier.walkout) {
        next.lostToday += 1;
        return [
          {
            ...customer,
            stage: 'leave',
            mood: 'angry',
            bubble: 'Too pricey',
            movingUntil: Date.now() + 1050,
            direction: 1,
          },
        ];
      }

      next.stock[customer.productKey] -= 1;
      return [
        {
          ...customer,
          stage: 'queue',
          mood: 'neutral',
          bubble: 'Ready to pay',
          movingUntil: Date.now() + 1050,
          direction: productByKey(customer.productKey).shopper.left < 43 ? 1 : -1,
        },
      ];
    }

    if (customer.stage === 'paying') {
      const sale = salePrice(next, customer.productKey);
      next.cash += sale;
      next.revenueToday += sale;
      next.servedToday += 1;
      next.popups.push({
        id: `sale-${customer.id}-${Date.now()}`,
        text: `+${currency.format(sale)}`,
        createdAt: Date.now(),
        offset: Math.random() * 18 - 9,
      });
      return [
        {
          ...customer,
          stage: 'leave',
          mood: 'happy',
          bubble: 'Served',
          movingUntil: Date.now() + 1050,
          direction: 1,
        },
      ];
    }

    if (customer.stage === 'leave') {
      return [];
    }

    return [customer];
  });

  return next;
}

const ONLINE_THEMES = ['blue', 'red', 'green', 'purple'];

function buildOnlinePlayers(roomPlayers) {
  return roomPlayers.map((roomPlayer, index) =>
    createPlayer(
      index + 1,
      roomPlayer.display_name,
      ONLINE_THEMES[index % ONLINE_THEMES.length],
      roomPlayer.role,
      roomPlayer.user_id,
    ),
  );
}

function customerPosition(player, customer) {
  if (customer.stage === 'enter' || customer.stage === 'leave') {
    return { left: 90, top: 82 };
  }

  if (customer.stage === 'shop') {
    return productByKey(customer.productKey).shopper;
  }

  if (customer.stage === 'paying') {
    return { left: 54, top: 66 };
  }

  const queueIndex = player.customers
    .filter((queued) => queued.stage === 'queue')
    .findIndex((queued) => queued.id === customer.id);
  const queueColumn = queueIndex % 4;
  const queueRow = Math.floor(queueIndex / 4);

  return { left: 43 - queueColumn * 6, top: 67 + queueColumn * 5 + queueRow * 9 };
}

function App() {
  const [screen, setScreen] = useState('menu');
  const [players, setPlayers] = useState(initialPlayers);
  const [onlineSession, setOnlineSession] = useState(null);
  const [roomPlayers, setRoomPlayers] = useState([]);
  const [onlineStatus, setOnlineStatus] = useState('');
  const [onlineError, setOnlineError] = useState('');
  const [channelReady, setChannelReady] = useState(false);
  const [chatLog, setChatLog] = useState([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [lockScroll, setLockScroll] = useState(true);
  const [reduceMotion, setReduceMotion] = useState(false);
  const nextCustomerId = useRef(1);
  const roomChannelRef = useRef(null);

  useEffect(() => {
    if (screen !== 'game' || (onlineSession && !onlineSession.isHost)) return undefined;

    const timer = window.setInterval(() => {
      setPlayers((current) =>
        current.map((player) => advanceStore(player, () => nextCustomerId.current++)),
      );
    }, 1450);

    return () => window.clearInterval(timer);
  }, [screen, onlineSession]);

  useEffect(() => {
    const locked = screen === 'game' && lockScroll;
    document.body.classList.toggle('game-locked', locked);
    if (!locked) return undefined;

    const preventTouchMove = (event) => {
      if (!(event.target instanceof Element) || !event.target.closest('.allow-scroll')) {
        event.preventDefault();
      }
    };

    document.addEventListener('touchmove', preventTouchMove, { passive: false });
    return () => {
      document.body.classList.remove('game-locked');
      document.removeEventListener('touchmove', preventTouchMove);
    };
  }, [screen, lockScroll]);

  useEffect(() => {
    document.body.classList.toggle('reduce-motion', reduceMotion);
    return () => document.body.classList.remove('reduce-motion');
  }, [reduceMotion]);

  const updatePlayer = (playerId, updater) => {
    setPlayers((current) =>
      current.map((player) => (player.id === playerId ? updater(player) : player)),
    );
  };

  const applyGameAction = useCallback(
    (playerId, type, payload = {}) => {
      if (type === 'restock') {
        updatePlayer(playerId, (player) => {
          if (player.role !== 'seller') return player;

          const units = {};
          PRODUCTS.forEach((product) => {
            const requested = Math.max(0, Number(payload.units?.[product.key]) || 0);
            units[product.key] = Math.min(requested, player.stockCap - player.stock[product.key]);
          });
          const cost = supplyCost(units);
          if (cost <= 0 || player.cash < cost) return player;

          const stock = { ...player.stock };
          PRODUCTS.forEach((product) => {
            stock[product.key] += units[product.key];
          });

          return {
            ...player,
            cash: player.cash - cost,
            expensesToday: player.expensesToday + cost,
            stock,
          };
        });
        return;
      }

      if (type === 'cycle-price') {
        updatePlayer(playerId, (player) => {
          if (player.role !== 'seller') return player;

          const nextTier =
            PRICE_ORDER[(PRICE_ORDER.indexOf(player.priceTier) + 1) % PRICE_ORDER.length];
          return { ...player, priceTier: nextTier };
        });
        return;
      }

      if (type === 'expand') {
        updatePlayer(playerId, (player) => {
          const cost = expandCost(player);
          if (
            player.role !== 'seller' ||
            player.stockCap >= MAX_STOCK_CAP ||
            player.cash < cost
          ) {
            return player;
          }

          return {
            ...player,
            cash: player.cash - cost,
            expensesToday: player.expensesToday + cost,
            stockCap: Math.min(MAX_STOCK_CAP, player.stockCap + EXPAND_STEP),
            expansions: player.expansions + 1,
          };
        });
        return;
      }

      if (type === 'serve') {
        updatePlayer(playerId, (player) => {
          if (player.role !== 'seller') return player;

          const queueIndex = player.customers.findIndex((customer) => customer.stage === 'queue');
          if (queueIndex === -1) return player;

          return {
            ...player,
            customers: player.customers.map((customer, index) =>
              index === queueIndex
                ? {
                    ...customer,
                    stage: 'paying',
                    mood: 'happy',
                    bubble: 'Paying',
                    movingUntil: Date.now() + 900,
                    direction: 1,
                  }
                : customer,
            ),
          };
        });
        return;
      }

    },
    [onlineSession],
  );

  const dispatchGameAction = useCallback(
    (playerId, type, payload = {}) => {
      if (onlineSession && !onlineSession.isHost) {
        roomChannelRef.current?.send({
          type: 'broadcast',
          event: 'player-action',
          payload: { playerId, type, ...payload },
        });
        return;
      }

      applyGameAction(playerId, type, payload);
    },
    [applyGameAction, onlineSession],
  );

  const handleRestock = (playerId, units) =>
    dispatchGameAction(playerId, 'restock', { units });
  const handleCyclePrice = (playerId) => dispatchGameAction(playerId, 'cycle-price');
  const handleExpand = (playerId) => dispatchGameAction(playerId, 'expand');
  const handleServe = (playerId) => dispatchGameAction(playerId, 'serve');
  const handleChatSend = (text) => {
    const name =
      players.find((p) => p.userId === onlineSession?.userId)?.name ||
      onlineSession?.player?.display_name ||
      'Player';
    const message = {
      userId: onlineSession?.userId || 'local',
      name,
      text: text.slice(0, 200),
      at: Date.now(),
    };
    setChatLog((log) => [...log.slice(-59), message]);
    roomChannelRef.current?.send({ type: 'broadcast', event: 'chat', payload: message });
  };

  const latestSnapshotRef = useRef(null);

    const startLocalGame = () => {
    setOnlineSession(null);
    setRoomPlayers([]);
    setChatLog([]);
    setPlayers([createPlayer(1, 'My Store', 'blue', 'seller', 'local')]);
    nextCustomerId.current = 1;
    setScreen('game');
  };

  const handleCreateRoom = async ({ displayName, role }) => {
    setOnlineError('');
    setOnlineStatus('Creating room...');

    try {
      const session = await createRoom({
        displayName,
        role,
        storeTheme: role === 'seller' ? 'blue' : null,
      });
      setOnlineSession(session);
      setRoomPlayers([session.player]);
      setScreen('online-lobby');
      setOnlineStatus(`Room ${session.room.code} created.`);
    } catch (error) {
      setOnlineError(error.message);
      setOnlineStatus('');
    }
  };

  const handleJoinRoom = async ({ roomCode, displayName, role }) => {
    setOnlineError('');
    setOnlineStatus('Joining room...');

    try {
      const session = await joinRoom({
        roomCode,
        displayName,
        role,
        storeTheme: role === 'seller' ? 'red' : null,
      });
      setOnlineSession(session);
      setScreen('online-lobby');
      setOnlineStatus(`Joined room ${session.room.code}.`);
    } catch (error) {
      setOnlineError(error.message);
      setOnlineStatus('');
    }
  };

  const handleStartOnlineMatch = async () => {
    if (!onlineSession?.isHost) return;

    const roster = roomPlayers.length > 0 ? roomPlayers : [onlineSession.player];
    if (!roster.some((roomPlayer) => roomPlayer.role === 'seller')) {
      setOnlineError('At least one player needs the Seller role.');
      return;
    }

    setPlayers(buildOnlinePlayers(roster));
    nextCustomerId.current = 1;
    setScreen('game');
    setOnlineStatus('Match started.');

    try {
      await updateRoomState(onlineSession.room.id, {
        status: 'playing',
        game_state: { startedAt: new Date().toISOString() },
      });
    } catch (error) {
      setOnlineError(error.message);
    }
  };

  const handleRestartMatch = () => {
    nextCustomerId.current = 1;
    if (onlineSession) {
      const roster = roomPlayers.length > 0 ? roomPlayers : [onlineSession.player];
      setPlayers(buildOnlinePlayers(roster));
    } else {
      setPlayers([createPlayer(1, 'My Store', 'blue', 'seller', 'local')]);
    }
    setSettingsOpen(false);
  };

  const handleBackToMenu = () => {
    if (roomChannelRef.current) {
      roomChannelRef.current.unsubscribe();
      roomChannelRef.current = null;
    }
    if (onlineSession) {
      leaveRoom(onlineSession.room.id, onlineSession.userId).catch(() => {});
    }
    setOnlineSession(null);
    setRoomPlayers([]);
    setChatLog([]);
    setChannelReady(false);
    setOnlineStatus('');
    setOnlineError('');
    setScreen('menu');
  };

  useEffect(() => {
    if (!onlineSession?.room?.id) return undefined;
    return subscribeToRoomPlayers(onlineSession.room.id, setRoomPlayers);
  }, [onlineSession?.room?.id]);

  useEffect(() => {
    const snapshot = { started: screen === 'game', players };
    latestSnapshotRef.current = snapshot;

    if (
      onlineSession?.isHost &&
      channelReady &&
      screen === 'game' &&
      roomChannelRef.current
    ) {
      roomChannelRef.current.send({
        type: 'broadcast',
        event: 'state-snapshot',
        payload: snapshot,
      });
    }
  }, [players, onlineSession, channelReady, screen]);

  useEffect(() => {
    if (!onlineSession?.room?.code) return undefined;

    const channel = openRoomChannel(onlineSession.room.code);
    roomChannelRef.current = channel;
    setChannelReady(false);

    channel
      .on('broadcast', { event: 'player-action' }, ({ payload }) => {
        if (onlineSession.isHost && payload?.playerId && payload?.type) {
          applyGameAction(payload.playerId, payload.type, payload);
        }
      })
      .on('broadcast', { event: 'state-snapshot' }, ({ payload }) => {
        if (onlineSession.isHost || !payload?.started) return;

        setPlayers(payload.players || []);
        setScreen('game');
      })
      .on('broadcast', { event: 'chat' }, ({ payload }) => {
        if (payload?.userId && payload.userId !== onlineSession.userId && payload.text) {
          setChatLog((log) => [...log.slice(-59), payload]);
        }
      })
      .on('broadcast', { event: 'request-state' }, () => {
        if (onlineSession.isHost && latestSnapshotRef.current) {
          channel.send({
            type: 'broadcast',
            event: 'state-snapshot',
            payload: latestSnapshotRef.current,
          });
        }
      })
      .subscribe((status) => {
        const ready = status === 'SUBSCRIBED';
        setChannelReady(ready);

        if (ready && !onlineSession.isHost) {
          channel.send({
            type: 'broadcast',
            event: 'request-state',
            payload: { userId: onlineSession.userId },
          });
        }
      });

    return () => {
      roomChannelRef.current = null;
      channel.unsubscribe();
    };
  }, [onlineSession, applyGameAction]);


  const canAdvanceOnline = !onlineSession || onlineSession.isHost;
  const canControlPlayer = (player) =>
    onlineSession ? player.userId === onlineSession.userId : player.userId === 'local';

  if (screen === 'menu') {
    return (
      <ModeSelect
        onLocal={startLocalGame}
        onOnline={() => setScreen('online-lobby')}
        supabaseReady={isSupabaseConfigured}
      />
    );
  }

  if (screen === 'online-lobby') {
    return (
      <OnlineLobby
        session={onlineSession}
        roomPlayers={roomPlayers}
        status={onlineStatus}
        error={onlineError}
        supabaseReady={isSupabaseConfigured}
        onCreateRoom={handleCreateRoom}
        onJoinRoom={handleJoinRoom}
        onStartMatch={handleStartOnlineMatch}
        onBack={handleBackToMenu}
        chatLog={chatLog}
        onSendChat={handleChatSend}
      />
    );
  }

  const firstPlayer = players[0];
  const secondPlayer = players[1] || players[0];

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className={`player-flag ${firstPlayer?.theme || 'blue'}`}>
          {firstPlayer ? `${firstPlayer.role === 'seller' ? 'PLAYER 1' : firstPlayer.role.toUpperCase()} - ${firstPlayer.name.toUpperCase()}` : 'PLAYER 1'}
        </div>

        <section className="main-sign" aria-label="Match status">
          <h1>{onlineSession ? 'SUPERMARKET TYCOON: MULTIPLAYER' : 'SUPERMARKET TYCOON: SOLO'}</h1>
          <div className="versus-strip" aria-label="Live cash comparison">
            {players.slice(0, 4).map((p, i) => (
              <span key={p.id} className={`vs-cash ${p.theme}`}>
                P{i + 1}: {currency.format(p.cash)}
              </span>
            ))}
          </div>
        </section>

        <div className={`player-flag ${secondPlayer?.theme || 'red'}`}>
          {secondPlayer ? `${secondPlayer.role === 'seller' ? 'PLAYER 2' : secondPlayer.role.toUpperCase()} - ${secondPlayer.name.toUpperCase()}` : 'PLAYER 2'}
        </div>
      </header>

      {onlineSession && (
        <div className="room-strip">
          Room <strong>{onlineSession.room.code}</strong> · {players.length} players ·{' '}
          {channelReady ? 'connected' : 'connecting…'}
          {canAdvanceOnline ? ' · you are host' : ' · waiting for host'}
          <button className="room-leave" type="button" onClick={handleBackToMenu}>
            LEAVE
          </button>
        </div>
      )}

      <section className="battle-grid allow-scroll" aria-label="Player stores">
        {players.map((player) =>
          player.role === 'seller' ? (
            <StorePanel
              key={player.id}
              player={player}
              canControl={canControlPlayer(player)}
              onRestock={handleRestock}
              onCyclePrice={handleCyclePrice}
              onExpand={handleExpand}
              onServe={handleServe}
            />
          ) : (
            <RolePanel
              key={player.id}
              player={player}
              sellers={players.filter((p) => p.role === 'seller')}
              canControl={canControlPlayer(player)}
              onServe={handleServe}
            />
          ),
        )}
      </section>

      {onlineSession && (
        <ChatDock messages={chatLog} onSend={handleChatSend} />
      )}

      <button
        className="settings-fab"
        type="button"
        aria-label="Settings"
        onClick={() => setSettingsOpen(true)}
      >
        ⚙️
      </button>

      {settingsOpen && (
        <SettingsModal
          lockScroll={lockScroll}
          onToggleLockScroll={setLockScroll}
          reduceMotion={reduceMotion}
          onToggleReduceMotion={setReduceMotion}
          canRestart={!onlineSession || onlineSession.isHost}
          onRestart={handleRestartMatch}
          onQuit={handleBackToMenu}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </main>
  );
}

function StorePanel({
  player,
  canControl = true,
  onRestock,
  onCyclePrice,
  onExpand,
  onServe,
}) {
  const [cart, setCart] = useState({});
  const queuedCount = player.customers.filter((customer) => customer.stage === 'queue').length;
  const activeCount = player.customers.filter((customer) => customer.stage !== 'leave').length;
  const expansionCost = expandCost(player);
  const nextTier = PRICE_ORDER[(PRICE_ORDER.indexOf(player.priceTier) + 1) % PRICE_ORDER.length];
  const storeLevel = 1 + player.expansions;
  const cartCost = supplyCost(cart);
  const cartCount = Object.values(cart).reduce((sum, qty) => sum + qty, 0);

  const adjustCart = (key, delta) => {
    setCart((current) => {
      const maxAdd = Math.max(0, player.stockCap - player.stock[key]);
      const next = Math.min(Math.max(0, (current[key] || 0) + delta), maxAdd);
      return { ...current, [key]: next };
    });
  };

  const buyCart = () => {
    if (cartCount === 0 || player.cash < cartCost) return;
    onRestock(player.id, cart);
    setCart({});
  };

  return (
    <article className={`player-panel ${player.theme}`}>
      <div className="player-ribbon">PLAYER {player.id} - {player.name.toUpperCase()}</div>

      <div className="screen-wrap">
        <StoreScene player={player} />

        <aside className="store-hud" aria-label={`${player.name} stats`}>
          <div>
            <span>Cash:</span>
            <strong>{currency.format(player.cash)}</strong>
          </div>
          <div>
            <span>Stock:</span>
            <strong>{stockPercentage(player)}%</strong>
          </div>
          <div>
            <span>Active Customers:</span>
            <strong>{activeCount}</strong>
          </div>
          <div>
            <span>Sales:</span>
            <strong>{currency.format(player.revenueToday)}</strong>
          </div>
          <div>
            <span>Costs:</span>
            <strong>{currency.format(player.expensesToday)}</strong>
          </div>
          <div>
            <span>Net Profit:</span>
            <strong className={player.revenueToday - player.expensesToday >= 0 ? 'hud-positive' : 'hud-negative'}>
              {currency.format(player.revenueToday - player.expensesToday)}
            </strong>
          </div>
          <div>
            <span>STORE LV {storeLevel}</span>
          </div>
        </aside>

        <section className="control-deck" aria-label={`${player.name} controls`}>
          <div className="supply-cart" aria-label="Supplies cart">
            <div className="supply-cart-head">🛒 SUPPLIES</div>
            {PRODUCTS.map((product) => {
              const inCart = cart[product.key] || 0;
              const space = player.stockCap - player.stock[product.key];
              return (
                <div className="supply-row" key={product.key}>
                  <span className="supply-name">{product.label}</span>
                  <span className="supply-price">{currency.format(product.cost)}/pc</span>
                  <span className="supply-qty">
                    <button type="button" disabled={!canControl || inCart <= 0} onClick={() => adjustCart(product.key, -1)}>−</button>
                    <b>{inCart}</b>
                    <button type="button" disabled={!canControl || space - inCart <= 0} onClick={() => adjustCart(product.key, 1)}>+</button>
                  </span>
                </div>
              );
            })}
            <button
              className="supply-buy"
              type="button"
              disabled={!canControl || cartCount === 0 || player.cash < cartCost}
              onClick={buyCart}
            >
              BUY {cartCount > 0 ? `· ${currency.format(cartCost)}` : '· cart empty'}
            </button>
          </div>

          <button
            className="action-button price"
            type="button"
            disabled={!canControl}
            onClick={() => onCyclePrice(player.id)}
          >
            <span className="button-icon tag-icon" />
            SET PRICE
            <small>{PRICE_TIERS[player.priceTier].label} to {PRICE_TIERS[nextTier].label}</small>
          </button>

          <button
            className="action-button expand"
            type="button"
            disabled={
              !canControl || player.stockCap >= MAX_STOCK_CAP || player.cash < expansionCost
            }
            onClick={() => onExpand(player.id)}
          >
            <span className="button-icon expand-icon" />
            UPGRADE LV {storeLevel + 1}
            <small>
              {player.stockCap >= MAX_STOCK_CAP ? 'MAX SIZE' : `${currency.format(expansionCost)} / +${EXPAND_STEP} cap`}
            </small>
          </button>

          <button
            className="action-button checkout"
            type="button"
            disabled={!canControl || queuedCount === 0}
            onClick={() => onServe(player.id)}
          >
            <span className="button-icon cart-icon" />
            CHECKOUT
            <small>{queuedCount} waiting</small>
          </button>
        </section>
      </div>
    </article>
  );
}

function StoreScene({ player, children }) {
  return (
    <section className="store-scene" aria-label={`${player.name} store floor`}>
      <div className="ceiling">
        <span />
        <span />
        <span />
      </div>
      <div className="back-wall">
        <div className={`store-sign ${player.theme}`}>{player.name.toUpperCase()}</div>
      </div>
      <div className="floor-grid" />
      <div className="freezer-wall">
        <span />
        <span />
        <span />
      </div>
      <div className="produce-wall">
        <span />
        <span />
        <span />
      </div>
      <div className="distant-aisles" aria-hidden="true">
        <span className="depth-aisle aisle-one" />
        <span className="depth-aisle aisle-two" />
        <span className="depth-aisle aisle-three" />
        <span className="depth-aisle aisle-four" />
      </div>
      <div className="front-endcap left-cap" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
      <div className="front-endcap right-cap" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>

      {PRODUCTS.map((product) => (
        <div
          className={`aisle-shelf ${product.key}`}
          style={{ left: `${product.shelf.left}%`, top: `${product.shelf.top}%` }}
          key={product.key}
        >
          <div className="shelf-header">
            <span>{product.short}</span>
            <strong>{product.label}</strong>
          </div>
          <div className="shelf-products" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
          </div>
          <div className="stock-track" aria-label={`${product.label} stock`}>
            <span style={{ width: `${(player.stock[product.key] / player.stockCap) * 100}%` }} />
          </div>
          <small>{player.stock[product.key]}/{player.stockCap}</small>
        </div>
      ))}

      <div className="checkout-zone">
        <div className="cashier-person" aria-hidden="true">
          <span className="cashier-leg left" />
          <span className="cashier-leg right" />
          <span className="cashier-body">
            <i className="cashier-arm left" />
            <i className="cashier-arm right" />
          </span>
          <span className="cashier-head">
            <i className="hair" />
            <i className="eye left" />
            <i className="eye right" />
            <i className="mouth" />
          </span>
        </div>
        <div className="checkout-counter">
          <div className="counter-display">
            <span className="register-screen" />
            <span className="scanner" />
          </div>
          <div className="conveyor">
            <i />
            <i />
            <i />
          </div>
        </div>
      </div>

      <div className="entry-mat">ENTRY</div>

      {player.customers.map((customer) => {
        const position = customerPosition(player, customer);
        const product = productByKey(customer.productKey);

        return (
          <div
            className={`customer ${customer.stage} ${customer.mood} variant-${customer.id % 4} ${
              Date.now() < customer.movingUntil ? 'moving' : 'idle'
            } ${customer.direction === -1 ? 'face-left' : 'face-right'}`}
            style={{ left: `${position.left}%`, top: `${position.top}%` }}
            key={customer.id}
          >
            <span className="speech-bubble">
              {customer.stage === 'shop' || customer.stage === 'queue'
                ? `${product.short} • ${currency.format(salePrice(player, product.key))}`
                : customer.bubble}
            </span>
            <span className="customer-shadow" aria-hidden="true" />
            <CartSprite />
            <CustomerSprite />
          </div>
        );
      })}

      {player.popups.map((popup) => (
        <span
          className="profit-popup"
          style={{ left: `${53 + popup.offset}%` }}
          key={popup.id}
        >
          {popup.text}
        </span>
      ))}
      {children}
    </section>
  );
}

function CartSprite() {
  return (
    <svg className="cart-svg" viewBox="0 0 48 42" aria-hidden="true">
      <path
        className="cart-handle-svg"
        d="M8 8 C4 10 4 15 8 16 L13 18"
        fill="none"
      />
      <path
        className="cart-frame-svg"
        d="M12 15 L41 15 L37 31 L15 31 Z"
        fill="none"
      />
      <path className="cart-goods-svg" d="M16 17 H38 L36 28 H17 Z" />
      <path className="cart-line-svg" d="M18 18 L20 31 M26 18 L27 31 M34 18 L33 31" fill="none" />
      <circle className="cart-wheel-svg left" cx="18" cy="36" r="4" />
      <circle className="cart-wheel-svg right" cx="35" cy="36" r="4" />
    </svg>
  );
}

function CustomerSprite() {
  return (
    <svg className="customer-svg" viewBox="0 0 72 104" aria-hidden="true">
      <g className="leg-svg back-leg">
        <path className="thigh-svg" d="M38 55 C40 62 41 68 40 75 L46 76 C48 68 47 61 45 55 Z" />
        <g className="shin-svg">
          <path d="M40 74 C41 81 44 87 46 93 L51 90 C49 84 47 79 46 74 Z" />
          <ellipse className="shoe-svg" cx="49" cy="93" rx="6" ry="3.5" />
        </g>
      </g>

      <g className="leg-svg front-leg">
        <path className="thigh-svg" d="M30 55 C28 63 27 69 28 76 L34 76 C36 69 37 62 37 55 Z" />
        <g className="shin-svg">
          <path d="M28 75 C28 82 26 88 24 94 L30 96 C33 89 35 82 34 75 Z" />
          <ellipse className="shoe-svg" cx="27" cy="96" rx="6" ry="3.5" />
        </g>
      </g>

      <g className="torso-svg">
        <path
          className="shirt-svg"
          d="M25 38 C25 32 30 29 36 29 C43 29 48 32 49 38 L51 61 C45 66 29 66 23 61 Z"
        />
        <path className="shirt-highlight" d="M35 32 C40 32 44 35 45 39 L46 59 C43 61 40 62 37 62 Z" />
        <path className="neck-svg" d="M33 27 H40 L39 34 H34 Z" />
      </g>

      <g className="arm-svg back-arm">
        <path d="M47 39 C52 44 54 50 55 57 L51 59 C49 53 47 48 44 43 Z" />
        <circle className="hand-svg" cx="53" cy="59" r="3.5" />
      </g>

      <g className="arm-svg front-arm">
        <path d="M26 39 C21 44 19 51 18 58 L22 60 C24 53 26 48 29 43 Z" />
        <circle className="hand-svg" cx="20" cy="60" r="3.5" />
      </g>

      <g className="head-svg">
        <circle className="ear-svg" cx="47" cy="20" r="3" />
        <circle className="face-svg" cx="37" cy="19" r="12" />
        <path
          className="hair-svg"
          d="M25 18 C25 8 32 4 39 6 C46 8 50 13 48 20 C43 15 37 14 31 16 C29 17 27 18 25 18 Z"
        />
        <circle className="eye-svg left" cx="40" cy="20" r="1.8" />
        <circle className="eye-svg right" cx="46" cy="20" r="1.8" />
        <path className="brow-svg left" d="M38 16 Q40 15 42 16" />
        <path className="brow-svg right" d="M44 16 Q46 15 48 16" />
        <path className="nose-svg" d="M47 21 L50 23 L47 24" />
        <path className="mouth-svg" d="M40 27 Q44 30 48 27" />
      </g>
    </svg>
  );
}

function ModeSelect({ onLocal, onOnline, supabaseReady }) {
  return (
    <main className="app-shell menu-shell">
      <section className="menu-card">
        <span className="eyebrow">Supermarket Tycoon</span>
        <h1>Business Game</h1>
        <p className="menu-sub">Play solo on this device, or open an online room and invite friends.</p>
        <div className="menu-actions">
          <button className="primary-action" type="button" onClick={onLocal}>
            SOLO — this device
          </button>
          <button className="menu-online" type="button" onClick={onOnline} disabled={!supabaseReady}>
            MULTIPLAYER — online room
          </button>
          {!supabaseReady && (
            <p className="menu-note">
              Multiplayer needs VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local
            </p>
          )}
        </div>
      </section>
    </main>
  );
}

function OnlineLobby({
  session,
  roomPlayers,
  status,
  error,
  supabaseReady,
  onCreateRoom,
  onJoinRoom,
  onStartMatch,
  onBack,
  chatLog = [],
  onSendChat,
}) {
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState('seller');
  const [roomCode, setRoomCode] = useState('');
  const busy = status.endsWith('...');

  if (!session) {
    return (
      <main className="app-shell menu-shell">
        <section className="menu-card">
          <span className="eyebrow">Supabase realtime</span>
          <h1>Online Room</h1>
          {!supabaseReady && (
            <p className="menu-error">
              Supabase is not configured — set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local.
            </p>
          )}
          <label className="field">
            <span>Player / store name</span>
            <input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="e.g. Blue Mart"
              maxLength={24}
            />
          </label>
          <div className="role-picker" role="group" aria-label="Role">
            {['seller', 'cashier'].map((r) => (
              <button
                key={r}
                type="button"
                className={`role-chip ${role === r ? 'selected' : ''}`}
                onClick={() => setRole(r)}
              >
                {r}
              </button>
            ))}
          </div>
          <div className="lobby-actions">
            <button
              className="primary-action"
              type="button"
              disabled={!supabaseReady || busy}
              onClick={() => onCreateRoom({ displayName: displayName.trim() || 'Player', role })}
            >
              Create Room
            </button>
            <div className="join-row">
              <input
                value={roomCode}
                onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                placeholder="ROOM CODE"
                maxLength={8}
              />
              <button
                type="button"
                disabled={!supabaseReady || busy || roomCode.trim().length < 4}
                onClick={() =>
                  onJoinRoom({ roomCode, displayName: displayName.trim() || 'Player', role })
                }
              >
                Join
              </button>
            </div>
          </div>
          {status && <p className="menu-status">{status}</p>}
          {error && <p className="menu-error">{error}</p>}
          <button className="link-button" type="button" onClick={onBack}>
            Back
          </button>
        </section>
      </main>
    );
  }

  return (
    <main className="app-shell menu-shell">
      <section className="menu-card">
        <span className="eyebrow">Room code</span>
        <h1>{session.room.code}</h1>
        <p className="menu-sub">
          Share this code — you are <strong>{session.player.display_name}</strong> ({session.player.role}
          {session.isHost ? ', host' : ''}).
        </p>
        <ul className="roster">
          {roomPlayers.map((p) => (
            <li key={p.id}>
              <span>{p.display_name}</span>
              <em>
                {p.role}
                {p.user_id === session.userId ? ' (you)' : ''}
              </em>
            </li>
          ))}
        </ul>
        {session.isHost ? (
          <button
            className="primary-action"
            type="button"
            onClick={onStartMatch}
            disabled={!roomPlayers.some((p) => p.role === 'seller')}
          >
            Start Match
          </button>
        ) : (
          <p className="menu-status">Waiting for the host to start…</p>
        )}
        {status && <p className="menu-status">{status}</p>}
        {error && <p className="menu-error">{error}</p>}

        <LobbyChat messages={chatLog} onSend={onSendChat} />

        <button className="link-button" type="button" onClick={onBack}>
          Leave room
        </button>
      </section>
    </main>
  );
}

function RolePanel({ player, sellers, canControl, onServe }) {
  return (
    <article className={`player-panel ${player.theme} role-panel`}>
      <div className="player-ribbon">{player.name.toUpperCase()} — CASHIER</div>
      <div className="role-body">
        <p className="role-stat">Cash: {currency.format(player.cash)}</p>
        {sellers.length === 0 && <p className="role-stat">No sellers in this room.</p>}
        {sellers.map((s) => {
          const waiting = s.customers.filter((c) => c.stage === 'queue').length;
          return (
            <button
              key={s.id}
              className="action-button checkout"
              type="button"
              disabled={!canControl || waiting === 0}
              onClick={() => onServe(s.id)}
            >
              SERVE {s.name.toUpperCase()}
              <small>{waiting} waiting</small>
            </button>
          );
        })}
      </div>
    </article>
  );
}

function LobbyChat({ messages, onSend }) {
  const [text, setText] = useState('');
  const listRef = useRef(null);

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages]);

  const send = () => {
    const trimmed = text.trim();
    if (!trimmed || !onSend) return;
    onSend(trimmed);
    setText('');
  };

  return (
    <section className="lobby-chat" aria-label="Room chat">
      <div className="lobby-chat-head">💬 GROUP CHAT</div>
      <ul className="chat-list allow-scroll" ref={listRef}>
        {messages.length === 0 && <li className="chat-empty">Coordinate here…</li>}
        {messages.map((m, i) => (
          <li key={`${m.at}-${i}`}>
            <b>{m.name}:</b> {m.text}
          </li>
        ))}
      </ul>
      <div className="chat-input-row">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && send()}
          placeholder="Message…"
          maxLength={200}
        />
        <button type="button" onClick={send}>
          Send
        </button>
      </div>
    </section>
  );
}

function ChatDock({ messages, onSend }) {
  const [open, setOpen] = useState(true);
  const [text, setText] = useState('');
  const listRef = useRef(null);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, open]);

  const send = () => {
    const trimmed = text.trim();
    if (!trimmed) return;
    onSend(trimmed);
    setText('');
  };

  return (
    <section className={`chat-dock ${open ? 'open' : 'closed'}`} aria-label="Room chat">
      <button className="chat-toggle" type="button" onClick={() => setOpen(!open)}>
        💬 CHAT
      </button>
      {open && (
        <div className="chat-body">
          <ul className="chat-list allow-scroll" ref={listRef}>
            {messages.length === 0 && <li className="chat-empty">Say hi to your group…</li>}
            {messages.map((m, i) => (
              <li key={`${m.at}-${i}`}>
                <b>{m.name}:</b> {m.text}
              </li>
            ))}
          </ul>
          <div className="chat-input-row">
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && send()}
              placeholder="Type a message…"
              maxLength={200}
            />
            <button type="button" onClick={send}>
              Send
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function SettingsModal({
  lockScroll,
  onToggleLockScroll,
  reduceMotion,
  onToggleReduceMotion,
  canRestart,
  onRestart,
  onQuit,
  onClose,
}) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section
        className="settings-panel allow-scroll"
        aria-label="Game settings"
        onClick={(event) => event.stopPropagation()}
      >
        <h2>SETTINGS</h2>

        <div className="settings-list">
          <button
            className={`settings-toggle ${lockScroll ? 'on' : ''}`}
            type="button"
            onClick={() => onToggleLockScroll(!lockScroll)}
          >
            <span>
              <strong>Lock screen</strong>
              <small>No page scroll or bounce while playing</small>
            </span>
            <i>{lockScroll ? 'ON' : 'OFF'}</i>
          </button>

          <button
            className={`settings-toggle ${reduceMotion ? 'on' : ''}`}
            type="button"
            onClick={() => onToggleReduceMotion(!reduceMotion)}
          >
            <span>
              <strong>Reduce motion</strong>
              <small>Calmer customer animations</small>
            </span>
            <i>{reduceMotion ? 'ON' : 'OFF'}</i>
          </button>
        </div>

        <div className="settings-actions">
          {canRestart && (
            <button className="settings-btn restart" type="button" onClick={onRestart}>
              RESTART MATCH
            </button>
          )}
          <button className="settings-btn quit" type="button" onClick={onQuit}>
            QUIT TO MENU
          </button>
          <button className="primary-action" type="button" onClick={onClose}>
            RESUME
          </button>
        </div>
      </section>
    </div>
  );
}

export default App;
