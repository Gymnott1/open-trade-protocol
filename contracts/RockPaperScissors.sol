// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
import "./TradeCore.sol";

/// Rulebook for 2-10 players. Moves: 1 rock, 2 paper, 3 scissors.
/// Use 2 players only when the stake has real value: with 3 or more, friends can gang up
/// on an honest player (see "KNOWN GAP" in test/attacks.test.js). Future work: a knockout of pairs.
contract RockPaperScissors {
    struct Game {
        uint8 round;
        uint8 maxRounds;
        uint32 window;      // seconds for each phase
        uint64 commitBy;
        uint64 revealBy;
        bool done;
        address[] players;
    }

    TradeCore public immutable core;
    mapping(uint256 => Game) private games;
    mapping(uint256 => mapping(address => bool)) public alive;
    mapping(uint256 => mapping(uint8 => mapping(address => bytes32))) public commits;
    mapping(uint256 => mapping(uint8 => mapping(address => uint8))) public moves;

    event Created(uint256 indexed id, address[] players, uint256 stake);
    event RoundStarted(uint256 indexed id, uint8 round, uint64 commitBy, uint64 revealBy);
    event Revealed(uint256 indexed id, uint8 round, address player, uint8 move);
    event Finished(uint256 indexed id, address[] winners);

    constructor(TradeCore c) { core = c; }

    function create(address[] calldata players, uint256 stake, uint32 window, uint8 maxRounds)
        external returns (uint256 id)
    {
        require(window >= 30 && window <= 1 days, "window");
        require(maxRounds >= 1 && maxRounds <= 10, "rounds");
        uint256[] memory amounts = new uint256[](players.length);
        for (uint256 i; i < players.length; i++) amounts[i] = stake;
        id = core.open(players, amounts, uint64(block.timestamp + 1 days), uint64(block.timestamp + 30 days));
        Game storage g = games[id];
        g.window = window;
        g.maxRounds = maxRounds;
        g.players = players;
        for (uint256 i; i < players.length; i++) alive[id][players[i]] = true;
        emit Created(id, players, stake);
    }

    function start(uint256 id) external {
        Game storage g = games[id];
        require(g.round == 0 && g.players.length > 0 && core.isActive(id), "cannot start");
        _nextRound(id, g);
    }

    /// Hash binds the move to this contract, chain, game, round and player, so copying is useless.
    function hashMove(uint256 id, uint8 round, address player, uint8 move, bytes32 salt)
        public view returns (bytes32)
    {
        return keccak256(abi.encode(address(this), block.chainid, id, round, player, move, salt));
    }

    function commit(uint256 id, bytes32 h) external {
        Game storage g = games[id];
        require(g.round > 0 && !g.done && block.timestamp <= g.commitBy, "not commit phase");
        require(alive[id][msg.sender], "not in game");
        require(commits[id][g.round][msg.sender] == 0 && h != 0, "already committed");
        commits[id][g.round][msg.sender] = h;
        core.clearOffers(id);
    }

    function reveal(uint256 id, uint8 move, bytes32 salt) external {
        Game storage g = games[id];
        require(g.round > 0 && !g.done && block.timestamp <= g.revealBy, "not reveal phase");
        require(block.timestamp > g.commitBy || _allCommitted(id, g), "others still committing");
        require(alive[id][msg.sender], "not in game");
        require(move >= 1 && move <= 3, "bad move");
        require(commits[id][g.round][msg.sender] == hashMove(id, g.round, msg.sender, move, salt), "hash mismatch");
        moves[id][g.round][msg.sender] = move;
        core.clearOffers(id);
        emit Revealed(id, g.round, msg.sender, move);
    }

    /// Anyone may call. No referee needed.
    function resolve(uint256 id) external {
        Game storage g = games[id];
        require(g.round > 0 && !g.done, "not running");
        require(core.isActive(id), "trade closed");

        uint8 mask;
        uint256 living;
        uint256 shown;
        for (uint256 i; i < g.players.length; i++) {
            address p = g.players[i];
            if (!alive[id][p]) continue;
            living++;
            uint8 m = moves[id][g.round][p];
            if (m != 0) { shown++; mask |= uint8(1 << (m - 1)); }
        }
        require(block.timestamp > g.revealBy || shown == living, "still revealing");

        // Nobody revealed: split between those still in.
        if (shown == 0) { _finish(id, g); return; }

        uint8 winning;                  // 0 means draw
        if (mask == 3) winning = 2;     // rock + paper
        else if (mask == 5) winning = 1; // rock + scissors
        else if (mask == 6) winning = 3; // paper + scissors

        uint256 survivors;
        for (uint256 i; i < g.players.length; i++) {
            address p = g.players[i];
            if (!alive[id][p]) continue;
            uint8 m = moves[id][g.round][p];
            if (m == 0 || (winning != 0 && m != winning)) alive[id][p] = false;
            else survivors++;
        }

        if (survivors == 1 || g.round == g.maxRounds) _finish(id, g);
        else _nextRound(id, g);
    }

    function game(uint256 id) external view returns (Game memory) { return games[id]; }

    function _nextRound(uint256 id, Game storage g) private {
        g.round++;
        g.commitBy = uint64(block.timestamp + g.window);
        g.revealBy = g.commitBy + g.window;
        core.clearOffers(id);
        emit RoundStarted(id, g.round, g.commitBy, g.revealBy);
    }

    function _allCommitted(uint256 id, Game storage g) private view returns (bool) {
        for (uint256 i; i < g.players.length; i++) {
            address p = g.players[i];
            if (alive[id][p] && commits[id][g.round][p] == 0) return false;
        }
        return true;
    }

    function _finish(uint256 id, Game storage g) private {
        g.done = true;
        uint256 n;
        for (uint256 i; i < g.players.length; i++) if (alive[id][g.players[i]]) n++;
        uint256 pot = core.info(id).pot;
        uint256[] memory shares = new uint256[](g.players.length);
        address[] memory winners = new address[](n);
        uint256 k;
        for (uint256 i; i < g.players.length; i++) {
            if (!alive[id][g.players[i]]) continue;
            shares[i] = pot / n + (k == 0 ? pot % n : 0);
            winners[k++] = g.players[i];
        }
        core.settle(id, shares);
        emit Finished(id, winners);
    }
}
