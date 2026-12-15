// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool, euint8, externalEuint8} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title Shadow Duel — Encrypted Strategy Game (Zama FHEVM)
/// @notice 2-player encrypted strategy. Move: 0=Attack, 1=Defense, 2=Trap.
///         Attack beats Trap, Trap beats Defense, Defense beats Attack. Same = draw.
///         First to 3 round wins takes the match.
/// @dev Moves stay encrypted end-to-end. Only the round outcome (0=draw,
///      1=player1, 2=player2) is made publicly decryptable, and finalizeRound
///      only trusts it after FHE.checkSignatures verifies the KMS proof.
///      Neither player can decrypt the opponent's move: each move handle is
///      ACL-allowed only to this contract and to its owner.
contract ShadowDuel is ZamaEthereumConfig {
    uint8 public constant STATE_WAITING = 0;
    uint8 public constant STATE_ACTIVE = 1;
    uint8 public constant STATE_RESOLVING = 2;
    uint8 public constant STATE_FINISHED = 3;

    uint8 public constant WIN_SCORE = 3;

    struct Duel {
        address player1;
        address player2;
        uint8 score1;
        uint8 score2;
        uint8 round;
        uint8 state;
        address winner;
        euint8 move1;
        euint8 move2;
        bool submitted1;
        bool submitted2;
        euint8 outcome;
    }

    mapping(uint256 => Duel) private _duels;
    uint256 private _duelCount;

    event DuelCreated(uint256 indexed duelId, address indexed player1);
    event DuelJoined(uint256 indexed duelId, address indexed player2);
    event MoveSubmitted(uint256 indexed duelId, address indexed player, uint8 round);
    event RoundResolving(uint256 indexed duelId, uint8 round, bytes32 outcomeHandle);
    event RoundFinalized(uint256 indexed duelId, uint8 round, uint8 outcome, uint8 score1, uint8 score2);
    event MatchFinished(uint256 indexed duelId, address indexed winner);

    error DuelNotFound(uint256 duelId);
    error WrongState(uint256 duelId, uint8 state);
    error CannotJoinOwnDuel(uint256 duelId);
    error NotAPlayer(uint256 duelId, address caller);
    error AlreadySubmitted(uint256 duelId, address caller);
    error MovesMissing(uint256 duelId);
    error InvalidOutcome(uint8 outcome);

    modifier duelExists(uint256 duelId) {
        if (duelId == 0 || duelId > _duelCount) revert DuelNotFound(duelId);
        _;
    }

    /// @notice Create a duel; caller becomes player1. Duel ids start at 1.
    function createDuel() external returns (uint256 duelId) {
        duelId = ++_duelCount;
        Duel storage d = _duels[duelId];
        d.player1 = msg.sender;
        d.round = 1;
        d.state = STATE_WAITING;
        emit DuelCreated(duelId, msg.sender);
    }

    /// @notice Join a waiting duel as player2. Cannot join your own duel,
    ///         and a duel can only be joined once (state leaves WAITING).
    function joinDuel(uint256 duelId) external duelExists(duelId) {
        Duel storage d = _duels[duelId];
        if (d.state != STATE_WAITING) revert WrongState(duelId, d.state);
        if (msg.sender == d.player1) revert CannotJoinOwnDuel(duelId);
        d.player2 = msg.sender;
        d.state = STATE_ACTIVE;
        emit DuelJoined(duelId, msg.sender);
    }

    /// @notice Submit an encrypted move (0=Attack, 1=Defense, 2=Trap).
    /// @dev Out-of-range moves are clamped to 0 (Attack) purely with FHE
    ///      select — no plaintext is ever revealed, and the tx does not
    ///      revert based on the secret value. ACL: only this contract and
    ///      the move owner can use/decrypt the handle; the opponent cannot.
    function submitMove(uint256 duelId, externalEuint8 encMove, bytes calldata proof)
        external
        duelExists(duelId)
    {
        Duel storage d = _duels[duelId];
        if (d.state != STATE_ACTIVE) revert WrongState(duelId, d.state);

        bool isP1 = msg.sender == d.player1;
        if (!isP1 && msg.sender != d.player2) revert NotAPlayer(duelId, msg.sender);
        if (isP1 ? d.submitted1 : d.submitted2) revert AlreadySubmitted(duelId, msg.sender);

        euint8 move = FHE.fromExternal(encMove, proof);
        ebool valid = FHE.le(move, FHE.asEuint8(2));
        euint8 clamped = FHE.select(valid, move, FHE.asEuint8(0));

        FHE.allowThis(clamped);
        FHE.allow(clamped, msg.sender);

        if (isP1) {
            d.move1 = clamped;
            d.submitted1 = true;
        } else {
            d.move2 = clamped;
            d.submitted2 = true;
        }
        emit MoveSubmitted(duelId, msg.sender, d.round);
    }

    /// @notice Compute the encrypted round outcome once both moves are in and
    ///         mark ONLY the outcome publicly decryptable.
    /// @dev Outcome: 0=draw, 1=player1 wins round, 2=player2 wins round.
    ///      Matrix: Attack(0)>Trap(2), Trap(2)>Defense(1), Defense(1)>Attack(0).
    ///      Pure eq/select chain — moves are never decrypted.
    function resolveRound(uint256 duelId) external duelExists(duelId) {
        Duel storage d = _duels[duelId];
        if (d.state != STATE_ACTIVE) revert WrongState(duelId, d.state);
        if (!d.submitted1 || !d.submitted2) revert MovesMissing(duelId);

        euint8 a = d.move1;
        euint8 b = d.move2;

        euint8 ifAAttack = FHE.select(FHE.eq(b, FHE.asEuint8(2)), FHE.asEuint8(1), FHE.asEuint8(2));
        euint8 ifADefense = FHE.select(FHE.eq(b, FHE.asEuint8(0)), FHE.asEuint8(1), FHE.asEuint8(2));
        euint8 ifATrap = FHE.select(FHE.eq(b, FHE.asEuint8(1)), FHE.asEuint8(1), FHE.asEuint8(2));

        euint8 outcome = FHE.select(
            FHE.eq(a, b),
            FHE.asEuint8(0),
            FHE.select(
                FHE.eq(a, FHE.asEuint8(0)),
                ifAAttack,
                FHE.select(FHE.eq(a, FHE.asEuint8(1)), ifADefense, ifATrap)
            )
        );

        FHE.allowThis(outcome);
        FHE.makePubliclyDecryptable(outcome);

        d.outcome = outcome;
        d.state = STATE_RESOLVING;
        emit RoundResolving(duelId, d.round, FHE.toBytes32(outcome));
    }

    /// @notice Finalize a resolving round with the publicly decrypted outcome
    ///         and its KMS decryption proof. Anyone may call this.
    /// @dev The claimed plaintext is only used after FHE.checkSignatures
    ///      verifies it against the stored outcome handle. State leaves
    ///      RESOLVING immediately, so the same proof cannot be replayed.
    function finalizeRound(uint256 duelId, uint8 outcomePlain, bytes calldata decryptionProof)
        external
        duelExists(duelId)
    {
        Duel storage d = _duels[duelId];
        if (d.state != STATE_RESOLVING) revert WrongState(duelId, d.state);
        if (outcomePlain > 2) revert InvalidOutcome(outcomePlain);

        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(d.outcome);
        // Cleartext type must match the encrypted type exactly (euint8 -> uint8).
        FHE.checkSignatures(handles, abi.encode(outcomePlain), decryptionProof);

        uint8 finishedRound = d.round;
        if (outcomePlain == 1) {
            d.score1 += 1;
        } else if (outcomePlain == 2) {
            d.score2 += 1;
        }
        emit RoundFinalized(duelId, finishedRound, outcomePlain, d.score1, d.score2);

        // Reset per-round state before any next round / match end.
        d.move1 = FHE.asEuint8(0);
        d.move2 = FHE.asEuint8(0);
        d.outcome = FHE.asEuint8(0);
        d.submitted1 = false;
        d.submitted2 = false;

        if (d.score1 >= WIN_SCORE || d.score2 >= WIN_SCORE) {
            d.winner = d.score1 >= WIN_SCORE ? d.player1 : d.player2;
            d.state = STATE_FINISHED;
            emit MatchFinished(duelId, d.winner);
        } else {
            d.round += 1;
            d.state = STATE_ACTIVE;
        }
    }

    function getDuel(uint256 duelId)
        external
        view
        duelExists(duelId)
        returns (
            address player1,
            address player2,
            uint8 score1,
            uint8 score2,
            uint8 round,
            uint8 state,
            address winner
        )
    {
        Duel storage d = _duels[duelId];
        return (d.player1, d.player2, d.score1, d.score2, d.round, d.state, d.winner);
    }

    /// @notice Handle of the encrypted outcome for the resolving round
    ///         (bytes32(0) when no round is resolving). Feed this to the
    ///         relayer SDK publicDecrypt, then call finalizeRound.
    function getOutcomeHandle(uint256 duelId) external view duelExists(duelId) returns (bytes32) {
        return FHE.toBytes32(_duels[duelId].outcome);
    }

    function hasSubmitted(uint256 duelId, address player) external view duelExists(duelId) returns (bool) {
        Duel storage d = _duels[duelId];
        if (player == d.player1) return d.submitted1;
        if (player == d.player2) return d.submitted2;
        return false;
    }

    function duelCount() external view returns (uint256) {
        return _duelCount;
    }
}
