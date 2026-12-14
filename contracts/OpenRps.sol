// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
import "./TradeCore.sol";

/// Rock paper scissors on an open board. Moves: 1 rock, 2 paper, 3 scissors.
///  1. The poster pays a stake and a 10% deposit and stores a fingerprint of a hidden move.
///  2. Anyone pays the same stake to claim the seat. The claim shows no move, so the poster learns nothing by seeing it.
///  3. The taker sends the move within 30 minutes, or the poster gets everything.
///  4. The poster reveals within the window, or the taker gets everything.
contract OpenRps is IOpenRulebook {
    struct Game {
        address taker;
        uint32 window;          // seconds the poster has to reveal
        uint8 move;             // the taker's; 0 until it is sent
        uint8 shown;            // the poster's once revealed; 4 if a player missed the deadline
        uint64 due;             // the taker's deadline first, then the poster's
        uint64 claimedIn;       // block of the claim
        uint64 postedIn;        // block of the post, where its event can be found
        bytes32 fingerprint;
    }

    /// One line of the board.
    struct Entry {
        uint256 id;
        TradeCore.State state;
        address poster;
        address taker;
        uint256 stake;
        uint32 window;
        uint64 takeBy;
        uint8 move;
        uint8 shown;
        uint64 due;
        uint64 postedIn;
        bytes32 fingerprint;
    }

    uint256 public constant MIN_STAKE = 0.0001 ether;
    uint256 public constant MOVE_TIME = 30 minutes;

    TradeCore public immutable core;
    mapping(uint256 => Game) private games;
    mapping(address => mapping(bytes32 => bool)) public used; // per poster, so nobody can use up another's fingerprint

    /// `label` is any public number. A wallet can use it to work out the secret again.
    event Challenge(uint256 indexed id, address indexed poster, uint256 stake, uint32 window, bytes32 fingerprint, bytes32 label);
    event Claimed(uint256 indexed id, address indexed taker, uint64 moveBy);
    event Moved(uint256 indexed id, uint8 move, uint64 revealBy);
    event Revealed(uint256 indexed id, uint8 move);
    event Missed(uint256 indexed id, address who); // this player missed the deadline

    constructor(TradeCore c) { core = c; }

    /// Contains the poster, so a copy is useless to anyone else, and the window, so a claim names the exact terms.
    function fingerprint(address poster, uint32 window, uint8 move, bytes32 secret) public view returns (bytes32) {
        return keccak256(abi.encode(address(this), block.chainid, poster, window, move, secret));
    }

    function onPost(uint256 id, address poster, uint256 paid, uint256 stake, bytes calldata data)
        external returns (uint64 takeBy, uint64 expiry)
    {
        require(msg.sender == address(core), "only core");
        (uint32 window, bytes32 print, bytes32 label) = abi.decode(data, (uint32, bytes32, bytes32));
        require(window == 4 hours || window == 24 hours, "4 or 24 hours");
        require(stake >= MIN_STAKE, "stake too small");
        require(paid == stake + stake / 10, "stake plus 10% deposit");
        // The same fingerprint twice would mean the same secret twice: revealing one game gives away the other.
        require(print != 0 && !used[poster][print], "fingerprint used");
        used[poster][print] = true;
        Game storage g = games[id];
        g.window = window;
        g.fingerprint = print;
        g.postedIn = uint64(block.number);
        takeBy = uint64(block.timestamp + (window == 4 hours ? 4 hours : 7 days));
        expiry = takeBy + 30 days;
        emit Challenge(id, poster, stake, window, print, label);
    }

    function onTake(uint256 id, address taker, bytes calldata data) external {
        require(msg.sender == address(core), "only core");
        Game storage g = games[id];
        require(abi.decode(data, (bytes32)) == g.fingerprint, "not this challenge");
        g.taker = taker;
        g.due = uint64(block.timestamp + MOVE_TIME);
        g.claimedIn = uint64(block.number);
        emit Claimed(id, taker, g.due);
    }

    /// The taker's move. Never in the block of the claim: a wallet that sends both together would show
    /// the move before the seat is taken, and the poster could still cancel.
    function play(uint256 id, uint8 move) external {
        Game storage g = games[id];
        require(msg.sender == g.taker && g.move == 0, "not your move");
        require(block.number > g.claimedIn, "claim first");
        require(block.timestamp <= g.due, "too late to move");
        require(core.isActive(id), "not active");
        require(move >= 1 && move <= 3, "bad move");
        g.move = move;
        g.due = uint64(block.timestamp + g.window);
        core.clearOffers(id); // the poster now knows the result, so earlier offers to split no longer count
        emit Moved(id, move, g.due);
    }

    /// Anyone who knows the secret may send it. It decides nothing: only the true move fits the fingerprint,
    /// and the money goes to the players.
    function reveal(uint256 id, uint8 move, bytes32 secret) external {
        Game storage g = games[id];
        require(g.move != 0 && core.isActive(id), "nothing to reveal");
        require(block.timestamp <= g.due, "too late to reveal");
        require(move >= 1 && move <= 3, "bad move");
        TradeCore.Trade memory t = core.info(id);
        require(fingerprint(t.parties[0], g.window, move, secret) == g.fingerprint, "does not fit");
        uint256 result = (move + 3 - g.move) % 3; // 0 draw, 1 the poster wins, 2 the taker wins
        uint256 stake = t.amounts[1];
        g.shown = move;
        emit Revealed(id, move);
        _split(id, result == 0 ? stake : result == 1 ? 0 : 2 * stake, t.pot);
    }

    /// Someone missed the deadline: the other player gets everything. Anyone may call.
    function finish(uint256 id) external {
        Game storage g = games[id];
        require(g.taker != address(0) && block.timestamp > g.due, "not yet");
        require(core.isActive(id), "not active");
        TradeCore.Trade memory t = core.info(id);
        g.shown = 4;
        emit Missed(id, g.move == 0 ? g.taker : t.parties[0]);
        _split(id, g.move == 0 ? 0 : t.pot, t.pot);
    }

    function game(uint256 id) external view returns (Game memory) { return games[id]; }

    /// The newest challenges with a number below `before` (0: from the top), at most `count`. Free to read, no server needed.
    function page(uint256 before, uint256 count) external view returns (Entry[] memory list) {
        list = new Entry[](count);
        uint256 found;
        for (uint256 id = before == 0 ? core.nextId() : before; id > 1 && found < count; ) {
            Game storage g = games[--id];
            if (g.fingerprint == 0) continue; // another kind of trade
            TradeCore.Trade memory t = core.info(id);
            list[found++] = Entry(id, t.state, t.parties[0], t.parties[1], t.amounts[1], g.window, t.fundBy, g.move, g.shown, g.due, g.postedIn, g.fingerprint);
        }
        assembly { mstore(list, found) }
    }

    function _split(uint256 id, uint256 toTaker, uint256 pot) private {
        uint256[] memory shares = new uint256[](2);
        (shares[0], shares[1]) = (pot - toTaker, toTaker);
        core.settle(id, shares);
    }
}
