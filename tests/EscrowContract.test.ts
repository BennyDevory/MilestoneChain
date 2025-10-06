import { describe, it, expect, beforeEach } from "vitest";
import { uintCV } from "@stacks/transactions";

const ERR_NOT_AUTHORIZED = 401;
const ERR_INVALID_PROJECT_ID = 402;
const ERR_INSUFFICIENT_BALANCE = 403;
const ERR_INVALID_AMOUNT = 404;
const ERR_PROJECT_NOT_FOUND = 405;
const ERR_ALREADY_FUNDED = 406;
const ERR_ESCROW_LOCKED = 407;
const ERR_INVALID_RECIPIENT = 409;
const ERR_INVALID_LOCK_PERIOD = 411;
const ERR_INVALID_FEE_RATE = 412;
const ERR_MAX_ESCROWS_EXCEEDED = 413;
const ERR_INVALID_STATUS = 414;
const ERR_AUTHORITY_NOT_SET = 416;
const ERR_REFUND_NOT_ALLOWED = 418;

interface Escrow {
  projectId: number;
  balance: number;
  fundedBy: string;
  recipient: string;
  lockUntil: number;
  feeAmount: number;
  status: string;
  timestamp: number;
}

interface EscrowUpdate {
  updatedBalance: number;
  updatedLockUntil: number;
  updater: string;
  updateTimestamp: number;
}

type OkResult<T> = { ok: true; value: T };
type ErrResult = { ok: false; value: number };
type Result<T> = OkResult<T> | ErrResult;

class EscrowContractMock {
  state: {
    admin: string;
    platformFeeRate: number;
    maxEscrows: number;
    escrowCounter: number;
    authorityContract: string | null;
    minLockPeriod: number;
    maxLockPeriod: number;
    escrows: Map<number, Escrow>;
    escrowByProject: Map<number, number>;
    escrowUpdates: Map<number, EscrowUpdate>;
  } = {
    admin: "ST1ADMIN",
    platformFeeRate: 5,
    maxEscrows: 10000,
    escrowCounter: 0,
    authorityContract: null,
    minLockPeriod: 144,
    maxLockPeriod: 52560,
    escrows: new Map(),
    escrowByProject: new Map(),
    escrowUpdates: new Map(),
  };
  blockHeight: number = 0;
  caller: string = "ST1CALLER";
  stxTransfers: Array<{ amount: number; from: string; to: string }> = [];

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      admin: "ST1ADMIN",
      platformFeeRate: 5,
      maxEscrows: 10000,
      escrowCounter: 0,
      authorityContract: null,
      minLockPeriod: 144,
      maxLockPeriod: 52560,
      escrows: new Map(),
      escrowByProject: new Map(),
      escrowUpdates: new Map(),
    };
    this.blockHeight = 0;
    this.caller = "ST1CALLER";
    this.stxTransfers = [];
  }

  setAuthorityContract(contractPrincipal: string): Result<boolean> {
    if (this.caller !== this.state.admin) return { ok: false, value: ERR_NOT_AUTHORIZED };
    this.state.authorityContract = contractPrincipal;
    return { ok: true, value: true };
  }

  setPlatformFeeRate(newRate: number): Result<boolean> {
    if (this.caller !== this.state.admin) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (newRate > 10) return { ok: false, value: ERR_INVALID_FEE_RATE };
    this.state.platformFeeRate = newRate;
    return { ok: true, value: true };
  }

  setMinLockPeriod(newMin: number): Result<boolean> {
    if (this.caller !== this.state.admin) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (newMin <= 0) return { ok: false, value: ERR_INVALID_LOCK_PERIOD };
    this.state.minLockPeriod = newMin;
    return { ok: true, value: true };
  }

  setMaxLockPeriod(newMax: number): Result<boolean> {
    if (this.caller !== this.state.admin) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (newMax <= this.state.minLockPeriod) return { ok: false, value: ERR_INVALID_LOCK_PERIOD };
    this.state.maxLockPeriod = newMax;
    return { ok: true, value: true };
  }

  fundProject(projectId: number, amount: number, recipient: string, lockPeriod: number): Result<number> {
    if (this.state.escrowCounter >= this.state.maxEscrows) return { ok: false, value: ERR_MAX_ESCROWS_EXCEEDED };
    if (projectId <= 0) return { ok: false, value: ERR_INVALID_PROJECT_ID };
    if (amount <= 0) return { ok: false, value: ERR_INVALID_AMOUNT };
    if (recipient === this.caller) return { ok: false, value: ERR_INVALID_RECIPIENT };
    if (lockPeriod < this.state.minLockPeriod || lockPeriod > this.state.maxLockPeriod) return { ok: false, value: ERR_INVALID_LOCK_PERIOD };
    if (this.state.escrowByProject.has(projectId)) return { ok: false, value: ERR_ALREADY_FUNDED };
    if (!this.state.authorityContract) return { ok: false, value: ERR_AUTHORITY_NOT_SET };

    const fee = Math.floor((amount * this.state.platformFeeRate) / 100);
    const netAmount = amount - fee;
    const lockUntil = this.blockHeight + lockPeriod;

    this.stxTransfers.push({ amount: fee, from: this.caller, to: this.state.authorityContract });
    this.stxTransfers.push({ amount: netAmount, from: this.caller, to: "contract" });

    const escrowId = this.state.escrowCounter;
    const escrow: Escrow = {
      projectId,
      balance: netAmount,
      fundedBy: this.caller,
      recipient,
      lockUntil,
      feeAmount: fee,
      status: "active",
      timestamp: this.blockHeight,
    };
    this.state.escrows.set(escrowId, escrow);
    this.state.escrowByProject.set(projectId, escrowId);
    this.state.escrowCounter++;
    return { ok: true, value: escrowId };
  }

  releaseFunds(escrowId: number, amount: number): Result<boolean> {
    const escrow = this.state.escrows.get(escrowId);
    if (!escrow) return { ok: false, value: ERR_PROJECT_NOT_FOUND };
    if (escrow.status !== "active") return { ok: false, value: ERR_INVALID_STATUS };
    if (this.blockHeight < escrow.lockUntil) return { ok: false, value: ERR_ESCROW_LOCKED };
    if (amount > escrow.balance) return { ok: false, value: ERR_INSUFFICIENT_BALANCE };

    this.stxTransfers.push({ amount, from: "contract", to: escrow.recipient });

    const newBalance = escrow.balance - amount;
    const updatedEscrow: Escrow = { ...escrow, balance: newBalance, timestamp: this.blockHeight };
    if (newBalance === 0) updatedEscrow.status = "released";
    this.state.escrows.set(escrowId, updatedEscrow);

    this.state.escrowUpdates.set(escrowId, {
      updatedBalance: newBalance,
      updatedLockUntil: escrow.lockUntil,
      updater: this.caller,
      updateTimestamp: this.blockHeight,
    });
    return { ok: true, value: true };
  }

  refund(escrowId: number): Result<boolean> {
    const escrow = this.state.escrows.get(escrowId);
    if (!escrow) return { ok: false, value: ERR_PROJECT_NOT_FOUND };
    if (this.caller !== this.state.admin) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (escrow.status !== "active") return { ok: false, value: ERR_INVALID_STATUS };
    if (this.blockHeight <= escrow.lockUntil + this.state.maxLockPeriod) return { ok: false, value: ERR_REFUND_NOT_ALLOWED };

    this.stxTransfers.push({ amount: escrow.balance, from: "contract", to: escrow.fundedBy });

    const updatedEscrow: Escrow = { ...escrow, balance: 0, status: "refunded", timestamp: this.blockHeight };
    this.state.escrows.set(escrowId, updatedEscrow);
    return { ok: true, value: true };
  }

  expireEscrow(escrowId: number): Result<boolean> {
    const escrow = this.state.escrows.get(escrowId);
    if (!escrow) return { ok: false, value: ERR_PROJECT_NOT_FOUND };
    if (this.caller !== this.state.admin) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (this.blockHeight <= escrow.lockUntil) return { ok: false, value: ERR_ESCROW_LOCKED };

    const updatedEscrow: Escrow = { ...escrow, status: "expired", timestamp: this.blockHeight };
    this.state.escrows.set(escrowId, updatedEscrow);
    return { ok: true, value: true };
  }

  updateLockPeriod(escrowId: number, newLockPeriod: number): Result<boolean> {
    const escrow = this.state.escrows.get(escrowId);
    if (!escrow) return { ok: false, value: ERR_PROJECT_NOT_FOUND };
    if (this.caller !== escrow.fundedBy) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (escrow.status !== "active") return { ok: false, value: ERR_INVALID_STATUS };
    if (newLockPeriod < this.state.minLockPeriod || newLockPeriod > this.state.maxLockPeriod) return { ok: false, value: ERR_INVALID_LOCK_PERIOD };

    const newLockUntil = this.blockHeight + newLockPeriod;
    const updatedEscrow: Escrow = { ...escrow, lockUntil: newLockUntil, timestamp: this.blockHeight };
    this.state.escrows.set(escrowId, updatedEscrow);

    this.state.escrowUpdates.set(escrowId, {
      updatedBalance: escrow.balance,
      updatedLockUntil: newLockUntil,
      updater: this.caller,
      updateTimestamp: this.blockHeight,
    });
    return { ok: true, value: true };
  }

  getEscrowCount(): Result<number> {
    return { ok: true, value: this.state.escrowCounter };
  }
}

describe("EscrowContract", () => {
  let contract: EscrowContractMock;

  beforeEach(() => {
    contract = new EscrowContractMock();
    contract.reset();
  });

  it("sets authority contract successfully", () => {
    contract.caller = "ST1ADMIN";
    const result = contract.setAuthorityContract("ST2AUTH");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toBe(true);
    }
    expect(contract.state.authorityContract).toBe("ST2AUTH");
  });

  it("rejects set authority by non-admin", () => {
    const result = contract.setAuthorityContract("ST2AUTH");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.value).toBe(ERR_NOT_AUTHORIZED);
    }
  });

  it("sets platform fee rate successfully", () => {
    contract.caller = "ST1ADMIN";
    const result = contract.setPlatformFeeRate(7);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toBe(true);
    }
    expect(contract.state.platformFeeRate).toBe(7);
  });

  it("rejects invalid fee rate", () => {
    contract.caller = "ST1ADMIN";
    const result = contract.setPlatformFeeRate(11);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.value).toBe(ERR_INVALID_FEE_RATE);
    }
  });

  it("funds project successfully", () => {
    contract.caller = "ST1ADMIN";
    contract.setAuthorityContract("ST2AUTH");
    contract.caller = "ST1CALLER";
    const result = contract.fundProject(1, 1000, "ST3RECIP", 200);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toBe(0);
    }
    const escrow = contract.state.escrows.get(0);
    expect(escrow?.projectId).toBe(1);
    expect(escrow?.balance).toBe(950);
    expect(escrow?.fundedBy).toBe("ST1CALLER");
    expect(escrow?.recipient).toBe("ST3RECIP");
    expect(escrow?.lockUntil).toBe(200);
    expect(escrow?.feeAmount).toBe(50);
    expect(escrow?.status).toBe("active");
    expect(contract.stxTransfers).toEqual([
      { amount: 50, from: "ST1CALLER", to: "ST2AUTH" },
      { amount: 950, from: "ST1CALLER", to: "contract" },
    ]);
  });

  it("rejects funding without authority", () => {
    const result = contract.fundProject(1, 1000, "ST3RECIP", 200);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.value).toBe(ERR_AUTHORITY_NOT_SET);
    }
  });

  it("rejects invalid amount", () => {
    contract.caller = "ST1ADMIN";
    contract.setAuthorityContract("ST2AUTH");
    contract.caller = "ST1CALLER";
    const result = contract.fundProject(1, 0, "ST3RECIP", 200);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.value).toBe(ERR_INVALID_AMOUNT);
    }
  });

  it("releases funds successfully", () => {
    contract.caller = "ST1ADMIN";
    contract.setAuthorityContract("ST2AUTH");
    contract.caller = "ST1CALLER";
    contract.fundProject(1, 1000, "ST3RECIP", 200);
    contract.blockHeight = 201;
    const result = contract.releaseFunds(0, 500);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toBe(true);
    }
    const escrow = contract.state.escrows.get(0);
    expect(escrow?.balance).toBe(450);
    expect(contract.stxTransfers.length).toBe(3);
    expect(contract.stxTransfers[2]).toEqual({ amount: 500, from: "contract", to: "ST3RECIP" });
  });

  it("rejects release when locked", () => {
    contract.caller = "ST1ADMIN";
    contract.setAuthorityContract("ST2AUTH");
    contract.caller = "ST1CALLER";
    contract.fundProject(1, 1000, "ST3RECIP", 200);
    const result = contract.releaseFunds(0, 500);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.value).toBe(ERR_ESCROW_LOCKED);
    }
  });

  it("refunds successfully", () => {
    contract.caller = "ST1ADMIN";
    contract.setAuthorityContract("ST2AUTH");
    contract.caller = "ST1CALLER";
    contract.fundProject(1, 1000, "ST3RECIP", 200);
    contract.blockHeight = 52561 + 200;
    contract.caller = "ST1ADMIN";
    const result = contract.refund(0);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toBe(true);
    }
    const escrow = contract.state.escrows.get(0);
    expect(escrow?.balance).toBe(0);
    expect(escrow?.status).toBe("refunded");
    expect(contract.stxTransfers[2]).toEqual({ amount: 950, from: "contract", to: "ST1CALLER" });
  });

  it("rejects refund too early", () => {
    contract.caller = "ST1ADMIN";
    contract.setAuthorityContract("ST2AUTH");
    contract.caller = "ST1CALLER";
    contract.fundProject(1, 1000, "ST3RECIP", 200);
    contract.caller = "ST1ADMIN";
    const result = contract.refund(0);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.value).toBe(ERR_REFUND_NOT_ALLOWED);
    }
  });

  it("expires escrow successfully", () => {
    contract.caller = "ST1ADMIN";
    contract.setAuthorityContract("ST2AUTH");
    contract.caller = "ST1CALLER";
    contract.fundProject(1, 1000, "ST3RECIP", 200);
    contract.blockHeight = 201;
    contract.caller = "ST1ADMIN";
    const result = contract.expireEscrow(0);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toBe(true);
    }
    const escrow = contract.state.escrows.get(0);
    expect(escrow?.status).toBe("expired");
  });

  it("rejects expire when not expired", () => {
    contract.caller = "ST1ADMIN";
    contract.setAuthorityContract("ST2AUTH");
    contract.caller = "ST1CALLER";
    contract.fundProject(1, 1000, "ST3RECIP", 200);
    contract.caller = "ST1ADMIN";
    const result = contract.expireEscrow(0);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.value).toBe(ERR_ESCROW_LOCKED);
    }
  });

  it("updates lock period successfully", () => {
    contract.caller = "ST1ADMIN";
    contract.setAuthorityContract("ST2AUTH");
    contract.caller = "ST1CALLER";
    contract.fundProject(1, 1000, "ST3RECIP", 200);
    const result = contract.updateLockPeriod(0, 300);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toBe(true);
    }
    const escrow = contract.state.escrows.get(0);
    expect(escrow?.lockUntil).toBe(300);
    const update = contract.state.escrowUpdates.get(0);
    expect(update?.updatedLockUntil).toBe(300);
  });

  it("rejects update by non-funder", () => {
    contract.caller = "ST1ADMIN";
    contract.setAuthorityContract("ST2AUTH");
    contract.caller = "ST1CALLER";
    contract.fundProject(1, 1000, "ST3RECIP", 200);
    contract.caller = "ST4OTHER";
    const result = contract.updateLockPeriod(0, 300);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.value).toBe(ERR_NOT_AUTHORIZED);
    }
  });

  it("gets escrow count correctly", () => {
    contract.caller = "ST1ADMIN";
    contract.setAuthorityContract("ST2AUTH");
    contract.caller = "ST1CALLER";
    contract.fundProject(1, 1000, "ST3RECIP", 200);
    contract.fundProject(2, 2000, "ST4RECIP", 300);
    const result = contract.getEscrowCount();
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toBe(2);
    }
  });

  it("parses parameters with Clarity types", () => {
    const projectId = uintCV(1);
    const amount = uintCV(1000);
    expect(projectId.value).toEqual(BigInt(1));
    expect(amount.value).toEqual(BigInt(1000));
  });
});