// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @dev Local behavior model for Circle USDC. Not Circle bytecode or an authority proof.
contract LocalUsdc is ERC20 {
    address public fixtureOwner;
    bool public paused;
    mapping(address => bool) public isBlacklisted;

    constructor(address to, uint256 initialSupply) ERC20("Local test USDC", "USDC") {
        fixtureOwner = msg.sender;
        _mint(to, initialSupply);
    }

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function pause() external onlyFixtureOwner {
        paused = true;
        emit Pause();
    }

    function unpause() external onlyFixtureOwner {
        paused = false;
        emit Unpause();
    }

    function blacklist(address account) external onlyFixtureOwner {
        isBlacklisted[account] = true;
        emit Blacklisted(account);
    }

    function unblacklist(address account) external onlyFixtureOwner {
        isBlacklisted[account] = false;
        emit UnBlacklisted(account);
    }

    function transfer(address to, uint256 value) public override returns (bool) {
        require(!paused, "Pausable: paused");
        require(!isBlacklisted[_msgSender()] && !isBlacklisted[to], "Blacklistable: account is blacklisted");
        return super.transfer(to, value);
    }

    function transferFrom(address from, address to, uint256 value) public override returns (bool) {
        require(!paused, "Pausable: paused");
        require(!isBlacklisted[from] && !isBlacklisted[to], "Blacklistable: account is blacklisted");
        return super.transferFrom(from, to, value);
    }

    function _update(address from, address to, uint256 value) internal override {
        require(!paused, "Pausable: paused");
        require(!isBlacklisted[from] && !isBlacklisted[to], "Blacklistable: account is blacklisted");
        super._update(from, to, value);
    }

    modifier onlyFixtureOwner() {
        require(msg.sender == fixtureOwner, "LocalUsdc: caller is not fixture owner");
        _;
    }

    event Pause();
    event Unpause();
    event Blacklisted(address indexed account);
    event UnBlacklisted(address indexed account);
}
