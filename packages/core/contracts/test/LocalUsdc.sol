// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @dev Six-decimal token for the disposable static-wallet fixture.
contract LocalUsdc is ERC20 {
    constructor(address to, uint256 initialSupply) ERC20("Local test USDC", "USDC") {
        _mint(to, initialSupply);
    }

    function decimals() public pure override returns (uint8) {
        return 6;
    }
}
