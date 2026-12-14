// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// One question, one vote per wallet, no money. Nobody can change, close or reset it.
/// It counts wallets and not people: anyone can make more wallets.
contract Poll {
    string public constant QUESTION =
        "Trade directly with strangers: code holds the money, and randomly picked users who stake money settle disputes. "
        "No company or government controls the code. Laws still apply to users, "
        "and mistakes may be impossible to reverse. Do you like this idea?";
    uint256 public yes;
    uint256 public no;
    mapping(address => bool) public voted;

    event Voted(address indexed voter, bool likes);

    function vote(bool likes) external {
        require(!voted[msg.sender], "already voted");
        voted[msg.sender] = true;
        if (likes) yes++; else no++;
        emit Voted(msg.sender, likes);
    }
}
