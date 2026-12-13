// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// TEST ONLY. A contract wallet that can re-enter a target, or refuse money, when it is paid.
contract Puppet {
    address public target;
    bytes public payload;
    bool public refuse;
    uint256 public attempts;
    uint256 public successes;

    function arm(address t, bytes calldata p) external { target = t; payload = p; }
    function setRefuse(bool r) external { refuse = r; }

    function exec(address t, uint256 value, bytes calldata data) external payable {
        (bool ok, bytes memory ret) = t.call{value: value}(data);
        if (!ok) assembly { revert(add(ret, 32), mload(ret)) }
    }

    receive() external payable {
        require(!refuse, "refused");
        if (target == address(0) || attempts >= 3) return;
        attempts++;
        (bool ok, ) = target.call(payload);
        if (ok) successes++;
    }
}
