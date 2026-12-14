// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

interface ICore {
    function take(uint256 id, address module, bytes calldata data) external payable;
    function settle(uint256 id, uint256[] calldata shares) external;
}

/// TEST ONLY. The design we rejected: the taker pays and shows the move in one transaction.
/// Used to check that the dodging tests really notice dodging.
contract OneStepRps {
    ICore public immutable core;
    mapping(uint256 => bytes32) public hashes;
    mapping(uint256 => uint8) public taken;

    constructor(ICore c) { core = c; }

    function onPost(uint256 id, address, uint256, uint256, bytes calldata data) external returns (uint64, uint64) {
        (, hashes[id], ) = abi.decode(data, (uint32, bytes32, bytes32));
        return (uint64(block.timestamp + 4 hours), uint64(block.timestamp + 40 days));
    }

    function onTake(uint256 id, address, bytes calldata data) external { taken[id] = abi.decode(data, (uint8)); }

    function reveal(uint256 id, uint8 move, uint256 stake, uint256 deposit) external {
        uint256[] memory s = new uint256[](2);
        uint8 d = (move + 3 - taken[id]) % 3;
        s[0] = deposit + (d == 1 ? 2 * stake : d == 0 ? stake : 0);
        s[1] = 2 * stake + deposit - s[0];
        core.settle(id, s);
    }
}

/// TEST ONLY. A rulebook that makes any calls it likes while a trade is being posted or taken.
contract HostileRulebook {
    address public immutable core;
    uint64 public takeBy;
    uint64 public expiry;
    bytes[] private calls;
    uint256 public worked;

    constructor(address c) { core = c; }

    function setTimes(uint64 t, uint64 e) external { takeBy = t; expiry = e; }
    function setCalls(bytes[] calldata c) external { delete calls; worked = 0; for (uint256 i; i < c.length; i++) calls.push(c[i]); }

    function run() public {
        for (uint256 i; i < calls.length; i++) {
            (bool ok, ) = core.call(calls[i]);
            if (ok) worked++;
        }
    }

    function onPost(uint256, address, uint256, uint256, bytes calldata) external returns (uint64, uint64) { run(); return (takeBy, expiry); }
    function onTake(uint256, address, bytes calldata) external { run(); }
    receive() external payable {}
}

/// TEST ONLY. A wallet that claims and moves in one transaction.
contract HastyWallet {
    function both(ICore core, address board, uint256 id, bytes calldata data, bytes calldata play) external payable {
        core.take{value: msg.value}(id, board, data);
        (bool ok, bytes memory ret) = board.call(play);
        if (!ok) assembly { revert(add(ret, 32), mload(ret)) }
    }
}
