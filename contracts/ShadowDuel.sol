// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.24;

import { FHE, ebool, euint8, externalEuint8 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaEthereumConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract ShadowDuel is ZamaEthereumConfig {
    uint8 public constant ROUNDS = 5;
    uint256 public constant TURN_WINDOW = 15 minutes;

    enum Phase { Lobby, Choosing, Reveal, Finished, Cancelled }

    struct Duel {
        address host;
        address guest;
        address invitedGuest;
        uint64 deadline;
        uint8 round;
        uint8 hostScore;
        uint8 guestScore;
        uint8 locked;
        Phase phase;
        address winner;
        euint8 hostMove;
        euint8 guestMove;
        ebool hostTrapUsed;
        ebool guestTrapUsed;
        euint8 result;
    }

    error UnsupportedChain();
    error InvalidDuel();
    error WrongPhase();
    error NotPlayer();
    error HostCannotJoin();
    error InviteOnly();
    error AlreadyLocked();
    error DeadlinePassed();
    error TooEarly();

    event DuelCreated(uint256 indexed duelId, address indexed host);
    event DuelJoined(uint256 indexed duelId, address indexed guest);
    event MoveLocked(uint256 indexed duelId, uint8 indexed round, address indexed player);
    event OutcomeReady(uint256 indexed duelId, uint8 indexed round, bytes32 handle);
    event RoundResolved(uint256 indexed duelId, uint8 indexed round, uint8 outcome, uint8 hostScore, uint8 guestScore);
    event DuelClosed(uint256 indexed duelId, address winner, Phase phase);

    uint256 public duelCount;
    mapping(uint256 => Duel) private duels;
    // A zero slot is unresolved. Outcomes are stored as outcome + 1.
    mapping(uint256 => mapping(uint8 => uint8)) public roundResults;

    constructor() {
        if (block.chainid != 11155111 && block.chainid != 31337) revert UnsupportedChain();
    }

    function createDuel(address invitedGuest) external returns (uint256 duelId) {
        duelId = ++duelCount;
        Duel storage duel = duels[duelId];
        if (invitedGuest == msg.sender) revert HostCannotJoin();
        duel.host = msg.sender;
        duel.invitedGuest = invitedGuest;
        emit DuelCreated(duelId, msg.sender);
    }

    function joinDuel(uint256 duelId) external {
        Duel storage duel = _duel(duelId);
        if (duel.phase != Phase.Lobby) revert WrongPhase();
        if (duel.host == msg.sender) revert HostCannotJoin();
        if (duel.invitedGuest != address(0) && duel.invitedGuest != msg.sender) revert InviteOnly();
        duel.guest = msg.sender;
        duel.round = 1;
        duel.phase = Phase.Choosing;
        duel.deadline = uint64(block.timestamp + TURN_WINDOW);
        duel.hostTrapUsed = FHE.allowThis(FHE.asEbool(false));
        duel.guestTrapUsed = duel.hostTrapUsed;
        emit DuelJoined(duelId, msg.sender);
    }

    function lockMove(uint256 duelId, uint8 round, externalEuint8 input, bytes calldata proof) external {
        Duel storage duel = _duel(duelId);
        if (duel.phase != Phase.Choosing || duel.round != round) revert WrongPhase();
        if (block.timestamp >= duel.deadline) revert DeadlinePassed();
        bool isHost = msg.sender == duel.host;
        if (!isHost && msg.sender != duel.guest) revert NotPlayer();
        uint8 bit = isHost ? 1 : 2;
        if ((duel.locked & bit) != 0) revert AlreadyLocked();

        euint8 move = FHE.allowThis(FHE.fromExternal(input, proof));
        if (isHost) duel.hostMove = move;
        else duel.guestMove = move;
        duel.locked |= bit;
        emit MoveLocked(duelId, duel.round, msg.sender);
        if (duel.locked == 3) _prepareOutcome(duelId, duel);
    }

    function revealRound(uint256 duelId, uint8 round, bytes calldata clearValues, bytes calldata proof) external {
        Duel storage duel = _duel(duelId);
        if (duel.phase != Phase.Reveal || duel.round != round) revert WrongPhase();
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = euint8.unwrap(duel.result);
        FHE.checkSignatures(handles, clearValues, proof);
        uint8 outcome = abi.decode(clearValues, (uint8));
        uint8 points = round == 3 ? 2 : 1;
        if (outcome == 1) duel.hostScore += points;
        if (outcome == 2) duel.guestScore += points;
        roundResults[duelId][round] = outcome + 1;
        duel.result = euint8.wrap(bytes32(0));
        emit RoundResolved(duelId, round, outcome, duel.hostScore, duel.guestScore);

        if (round == ROUNDS) {
            address winner;
            if (duel.hostScore > duel.guestScore) winner = duel.host;
            if (duel.guestScore > duel.hostScore) winner = duel.guest;
            _close(duelId, duel, winner, Phase.Finished);
        } else {
            ++duel.round;
            duel.locked = 0;
            duel.phase = Phase.Choosing;
            duel.deadline = uint64(block.timestamp + TURN_WINDOW);
        }
    }

    function cancelLobby(uint256 duelId) external {
        Duel storage duel = _duel(duelId);
        if (duel.phase != Phase.Lobby) revert WrongPhase();
        if (duel.host != msg.sender) revert NotPlayer();
        _close(duelId, duel, address(0), Phase.Cancelled);
    }

    function settleTimeout(uint256 duelId) external {
        Duel storage duel = _duel(duelId);
        if (duel.phase != Phase.Choosing) revert WrongPhase();
        if (block.timestamp < duel.deadline) revert TooEarly();
        if (duel.locked == 0) _close(duelId, duel, address(0), Phase.Cancelled);
        else _close(duelId, duel, duel.locked == 1 ? duel.host : duel.guest, Phase.Finished);
    }

    function getDuel(uint256 duelId) external view returns (
        address host, address guest, uint64 deadline, uint8 round, uint8 hostScore, uint8 guestScore,
        uint8 locked, Phase phase, address winner, bytes32 resultHandle, address invitedGuest
    ) {
        Duel storage duel = _duel(duelId);
        return (duel.host, duel.guest, duel.deadline, duel.round, duel.hostScore, duel.guestScore,
            duel.locked, duel.phase, duel.winner, euint8.unwrap(duel.result), duel.invitedGuest);
    }

    function _prepareOutcome(uint256 duelId, Duel storage duel) private {
        euint8 host = duel.hostMove;
        euint8 guest = duel.guestMove;
        ebool hostTrap = FHE.eq(host, 2);
        ebool guestTrap = FHE.eq(guest, 2);
        ebool hostValid = FHE.and(FHE.le(host, 2), FHE.not(FHE.and(hostTrap, duel.hostTrapUsed)));
        ebool guestValid = FHE.and(FHE.le(guest, 2), FHE.not(FHE.and(guestTrap, duel.guestTrapUsed)));
        duel.hostTrapUsed = FHE.allowThis(FHE.or(hostTrap, duel.hostTrapUsed));
        duel.guestTrapUsed = FHE.allowThis(FHE.or(guestTrap, duel.guestTrapUsed));

        // A move beats the following move in the Strike, Guard, Trap cycle.
        euint8 counteredMove = FHE.select(hostTrap, FHE.asEuint8(0), FHE.add(host, 1));
        ebool hostBeatsGuest = FHE.eq(counteredMove, guest);
        ebool different = FHE.ne(host, guest);
        ebool hostWins = FHE.and(hostValid, FHE.or(FHE.not(guestValid), hostBeatsGuest));
        ebool guestWins = FHE.and(guestValid, FHE.or(FHE.not(hostValid), FHE.and(different, FHE.not(hostBeatsGuest))));
        euint8 result = FHE.select(hostWins, FHE.asEuint8(1), FHE.select(guestWins, FHE.asEuint8(2), FHE.asEuint8(0)));
        duel.result = FHE.makePubliclyDecryptable(FHE.allowThis(result));
        duel.hostMove = euint8.wrap(bytes32(0));
        duel.guestMove = euint8.wrap(bytes32(0));
        duel.phase = Phase.Reveal;
        duel.deadline = 0;
        emit OutcomeReady(duelId, duel.round, euint8.unwrap(result));
    }

    function _close(uint256 duelId, Duel storage duel, address winner, Phase phase) private {
        duel.winner = winner;
        duel.phase = phase;
        duel.deadline = 0;
        duel.hostMove = euint8.wrap(bytes32(0));
        duel.guestMove = euint8.wrap(bytes32(0));
        emit DuelClosed(duelId, winner, phase);
    }

    function _duel(uint256 duelId) private view returns (Duel storage duel) {
        duel = duels[duelId];
        if (duel.host == address(0)) revert InvalidDuel();
    }
}
