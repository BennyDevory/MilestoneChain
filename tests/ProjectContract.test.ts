import { describe, it, expect, beforeEach } from "vitest";
import { stringUtf8CV, uintCV, principalCV, listCV, tupleCV } from "@stacks/transactions";

const ERR_NOT_AUTHORIZED = 100;
const ERR_INVALID_MILESTONE_DESC = 101;
const ERR_INVALID_MILESTONE_PERCENT = 102;
const ERR_INVALID_MILESTONE_DEADLINE = 103;
const ERR_INVALID_MILESTONE_STATUS = 104;
const ERR_INVALID_TOTAL_FUNDS = 105;
const ERR_INVALID_CURRENT_MILESTONE = 106;
const ERR_PROJECT_ALREADY_EXISTS = 107;
const ERR_PROJECT_NOT_FOUND = 108;
const ERR_INVALID_PROJECT_TYPE = 110;
const ERR_INVALID_MAX_MILESTONES = 112;
const ERR_INVALID_PROJECT_NAME = 113;
const ERR_MAX_PROJECTS_EXCEEDED = 114;
const ERR_INVALID_UPDATE_PARAM = 115;
const ERR_INVALID_OWNER = 111;
const ERR_MILESTONES_PERCENT_SUM = 119;

interface Milestone {
  desc: string;
  percent: number;
  deadline: number;
  status: string;
}

interface Project {
  name: string;
  owner: string;
  milestones: Milestone[];
  totalFunds: number;
  currentMilestone: number;
  timestamp: number;
  projectType: string;
  status: string;
  maxMilestones: number;
}

interface ProjectUpdate {
  updateName: string;
  updateMilestones: Milestone[];
  updateTimestamp: number;
  updater: string;
}

interface Result<T> {
  ok: boolean;
  value: T;
}

class ProjectContractMock {
  state: {
    nextProjectId: number;
    maxProjects: number;
    creationFee: number;
    authorityContract: string | null;
    projects: Map<number, Project>;
    projectUpdates: Map<number, ProjectUpdate>;
    projectsByName: Map<string, number>;
  } = {
    nextProjectId: 0,
    maxProjects: 500,
    creationFee: 500,
    authorityContract: null,
    projects: new Map(),
    projectUpdates: new Map(),
    projectsByName: new Map(),
  };
  blockHeight: number = 0;
  caller: string = "ST1TEST";
  authorities: Set<string> = new Set(["ST1TEST"]);
  stxTransfers: Array<{ amount: number; from: string; to: string | null }> = [];

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      nextProjectId: 0,
      maxProjects: 500,
      creationFee: 500,
      authorityContract: null,
      projects: new Map(),
      projectUpdates: new Map(),
      projectsByName: new Map(),
    };
    this.blockHeight = 0;
    this.caller = "ST1TEST";
    this.authorities = new Set(["ST1TEST"]);
    this.stxTransfers = [];
  }

  isVerifiedAuthority(principal: string): Result<boolean> {
    return { ok: true, value: this.authorities.has(principal) };
  }

  setAuthorityContract(contractPrincipal: string): Result<boolean> {
    if (contractPrincipal === "SP000000000000000000002Q6VF78") {
      return { ok: false, value: false };
    }
    if (this.state.authorityContract !== null) {
      return { ok: false, value: false };
    }
    this.state.authorityContract = contractPrincipal;
    return { ok: true, value: true };
  }

  setCreationFee(newFee: number): Result<boolean> {
    if (!this.state.authorityContract) return { ok: false, value: false };
    this.state.creationFee = newFee;
    return { ok: true, value: true };
  }

  createProject(
    name: string,
    milestones: Milestone[],
    totalFunds: number,
    projectType: string,
    maxMilestones: number
  ): Result<number> {
    if (this.state.nextProjectId >= this.state.maxProjects) return { ok: false, value: ERR_MAX_PROJECTS_EXCEEDED };
    if (!name || name.length > 100) return { ok: false, value: ERR_INVALID_PROJECT_NAME };
    if (totalFunds <= 0) return { ok: false, value: ERR_INVALID_TOTAL_FUNDS };
    if (!["freelance", "crowdfund", "development"].includes(projectType)) return { ok: false, value: ERR_INVALID_PROJECT_TYPE };
    if (maxMilestones <= 0 || maxMilestones > 10) return { ok: false, value: ERR_INVALID_MAX_MILESTONES };
    if (this.state.projectsByName.has(name)) return { ok: false, value: ERR_PROJECT_ALREADY_EXISTS };
    if (!this.state.authorityContract) return { ok: false, value: ERR_INVALID_OWNER };
    const percentSum = milestones.reduce((sum, m) => sum + m.percent, 0);
    if (percentSum !== 100) return { ok: false, value: ERR_MILESTONES_PERCENT_SUM };
    for (const m of milestones) {
      if (!m.desc || m.desc.length > 100) return { ok: false, value: ERR_INVALID_MILESTONE_DESC };
      if (m.percent <= 0 || m.percent > 100) return { ok: false, value: ERR_INVALID_MILESTONE_PERCENT };
      if (m.deadline <= this.blockHeight) return { ok: false, value: ERR_INVALID_MILESTONE_DEADLINE };
      if (!["pending", "approved", "rejected"].includes(m.status)) return { ok: false, value: ERR_INVALID_MILESTONE_STATUS };
    }

    this.stxTransfers.push({ amount: this.state.creationFee, from: this.caller, to: this.state.authorityContract });

    const id = this.state.nextProjectId;
    const project: Project = {
      name,
      owner: this.caller,
      milestones,
      totalFunds,
      currentMilestone: 0,
      timestamp: this.blockHeight,
      projectType,
      status: "active",
      maxMilestones,
    };
    this.state.projects.set(id, project);
    this.state.projectsByName.set(name, id);
    this.state.nextProjectId++;
    return { ok: true, value: id };
  }

  getProject(id: number): Project | null {
    return this.state.projects.get(id) || null;
  }

  updateProject(id: number, updateName: string, updateMilestones: Milestone[]): Result<boolean> {
    const project = this.state.projects.get(id);
    if (!project) return { ok: false, value: false };
    if (project.owner !== this.caller) return { ok: false, value: false };
    if (!updateName || updateName.length > 100) return { ok: false, value: false };
    const percentSum = updateMilestones.reduce((sum, m) => sum + m.percent, 0);
    if (percentSum !== 100) return { ok: false, value: false };
    for (const m of updateMilestones) {
      if (!m.desc || m.desc.length > 100) return { ok: false, value: false };
      if (m.percent <= 0 || m.percent > 100) return { ok: false, value: false };
      if (m.deadline <= this.blockHeight) return { ok: false, value: false };
      if (!["pending", "approved", "rejected"].includes(m.status)) return { ok: false, value: false };
    }
    if (this.state.projectsByName.has(updateName) && this.state.projectsByName.get(updateName) !== id) {
      return { ok: false, value: false };
    }

    const updated: Project = {
      ...project,
      name: updateName,
      milestones: updateMilestones,
      timestamp: this.blockHeight,
    };
    this.state.projects.set(id, updated);
    this.state.projectsByName.delete(project.name);
    this.state.projectsByName.set(updateName, id);
    this.state.projectUpdates.set(id, {
      updateName,
      updateMilestones,
      updateTimestamp: this.blockHeight,
      updater: this.caller,
    });
    return { ok: true, value: true };
  }

  getProjectCount(): Result<number> {
    return { ok: true, value: this.state.nextProjectId };
  }

  checkProjectExistence(name: string): Result<boolean> {
    return { ok: true, value: this.state.projectsByName.has(name) };
  }
}

describe("ProjectContract", () => {
  let contract: ProjectContractMock;

  beforeEach(() => {
    contract = new ProjectContractMock();
    contract.reset();
  });

  it("creates a project successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    const milestones: Milestone[] = [
      { desc: "Milestone 1", percent: 50, deadline: 100, status: "pending" },
      { desc: "Milestone 2", percent: 50, deadline: 200, status: "pending" }
    ];
    const result = contract.createProject(
      "TestProject",
      milestones,
      10000,
      "freelance",
      2
    );
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);

    const project = contract.getProject(0);
    expect(project?.name).toBe("TestProject");
    expect(project?.totalFunds).toBe(10000);
    expect(project?.projectType).toBe("freelance");
    expect(project?.milestones).toEqual(milestones);
    expect(contract.stxTransfers).toEqual([{ amount: 500, from: "ST1TEST", to: "ST2TEST" }]);
  });

  it("rejects duplicate project names", () => {
    contract.setAuthorityContract("ST2TEST");
    const milestones: Milestone[] = [
      { desc: "Milestone 1", percent: 50, deadline: 100, status: "pending" },
      { desc: "Milestone 2", percent: 50, deadline: 200, status: "pending" }
    ];
    contract.createProject(
      "Duplicate",
      milestones,
      10000,
      "freelance",
      2
    );
    const result = contract.createProject(
      "Duplicate",
      milestones,
      20000,
      "crowdfund",
      3
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_PROJECT_ALREADY_EXISTS);
  });

  it("rejects project creation without authority contract", () => {
    const milestones: Milestone[] = [
      { desc: "Milestone 1", percent: 50, deadline: 100, status: "pending" },
      { desc: "Milestone 2", percent: 50, deadline: 200, status: "pending" }
    ];
    const result = contract.createProject(
      "NoAuth",
      milestones,
      10000,
      "freelance",
      2
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_OWNER);
  });

  it("rejects invalid total funds", () => {
    contract.setAuthorityContract("ST2TEST");
    const milestones: Milestone[] = [
      { desc: "Milestone 1", percent: 50, deadline: 100, status: "pending" },
      { desc: "Milestone 2", percent: 50, deadline: 200, status: "pending" }
    ];
    const result = contract.createProject(
      "InvalidFunds",
      milestones,
      0,
      "freelance",
      2
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_TOTAL_FUNDS);
  });

  it("rejects invalid project type", () => {
    contract.setAuthorityContract("ST2TEST");
    const milestones: Milestone[] = [
      { desc: "Milestone 1", percent: 50, deadline: 100, status: "pending" },
      { desc: "Milestone 2", percent: 50, deadline: 200, status: "pending" }
    ];
    const result = contract.createProject(
      "InvalidType",
      milestones,
      10000,
      "invalid",
      2
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_PROJECT_TYPE);
  });

  it("rejects invalid max milestones", () => {
    contract.setAuthorityContract("ST2TEST");
    const milestones: Milestone[] = [
      { desc: "Milestone 1", percent: 50, deadline: 100, status: "pending" },
      { desc: "Milestone 2", percent: 50, deadline: 200, status: "pending" }
    ];
    const result = contract.createProject(
      "InvalidMax",
      milestones,
      10000,
      "freelance",
      11
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_MAX_MILESTONES);
  });

  it("rejects milestones percent sum not 100", () => {
    contract.setAuthorityContract("ST2TEST");
    const milestones: Milestone[] = [
      { desc: "Milestone 1", percent: 60, deadline: 100, status: "pending" },
      { desc: "Milestone 2", percent: 50, deadline: 200, status: "pending" }
    ];
    const result = contract.createProject(
      "InvalidSum",
      milestones,
      10000,
      "freelance",
      2
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_MILESTONES_PERCENT_SUM);
  });

  it("updates a project successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    const initialMilestones: Milestone[] = [
      { desc: "Initial 1", percent: 50, deadline: 100, status: "pending" },
      { desc: "Initial 2", percent: 50, deadline: 200, status: "pending" }
    ];
    contract.createProject(
      "OldProject",
      initialMilestones,
      10000,
      "freelance",
      2
    );
    const updateMilestones: Milestone[] = [
      { desc: "Updated 1", percent: 30, deadline: 150, status: "approved" },
      { desc: "Updated 2", percent: 30, deadline: 250, status: "pending" },
      { desc: "Updated 3", percent: 40, deadline: 300, status: "pending" }
    ];
    const result = contract.updateProject(0, "NewProject", updateMilestones);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const project = contract.getProject(0);
    expect(project?.name).toBe("NewProject");
    expect(project?.milestones).toEqual(updateMilestones);
    const update = contract.state.projectUpdates.get(0);
    expect(update?.updateName).toBe("NewProject");
    expect(update?.updateMilestones).toEqual(updateMilestones);
    expect(update?.updater).toBe("ST1TEST");
  });

  it("rejects update for non-existent project", () => {
    contract.setAuthorityContract("ST2TEST");
    const updateMilestones: Milestone[] = [
      { desc: "Updated 1", percent: 50, deadline: 150, status: "pending" },
      { desc: "Updated 2", percent: 50, deadline: 250, status: "pending" }
    ];
    const result = contract.updateProject(99, "NewProject", updateMilestones);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("rejects update by non-owner", () => {
    contract.setAuthorityContract("ST2TEST");
    const initialMilestones: Milestone[] = [
      { desc: "Initial 1", percent: 50, deadline: 100, status: "pending" },
      { desc: "Initial 2", percent: 50, deadline: 200, status: "pending" }
    ];
    contract.createProject(
      "TestProject",
      initialMilestones,
      10000,
      "freelance",
      2
    );
    contract.caller = "ST3FAKE";
    const updateMilestones: Milestone[] = [
      { desc: "Updated 1", percent: 50, deadline: 150, status: "pending" },
      { desc: "Updated 2", percent: 50, deadline: 250, status: "pending" }
    ];
    const result = contract.updateProject(0, "NewProject", updateMilestones);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("sets creation fee successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.setCreationFee(1000);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.creationFee).toBe(1000);
    const milestones: Milestone[] = [
      { desc: "Milestone 1", percent: 50, deadline: 100, status: "pending" },
      { desc: "Milestone 2", percent: 50, deadline: 200, status: "pending" }
    ];
    contract.createProject(
      "TestProject",
      milestones,
      10000,
      "freelance",
      2
    );
    expect(contract.stxTransfers).toEqual([{ amount: 1000, from: "ST1TEST", to: "ST2TEST" }]);
  });

  it("rejects creation fee change without authority contract", () => {
    const result = contract.setCreationFee(1000);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });

  it("returns correct project count", () => {
    contract.setAuthorityContract("ST2TEST");
    const milestones1: Milestone[] = [
      { desc: "M1", percent: 100, deadline: 100, status: "pending" }
    ];
    const milestones2: Milestone[] = [
      { desc: "M1", percent: 100, deadline: 100, status: "pending" }
    ];
    contract.createProject(
      "Project1",
      milestones1,
      10000,
      "freelance",
      1
    );
    contract.createProject(
      "Project2",
      milestones2,
      20000,
      "crowdfund",
      1
    );
    const result = contract.getProjectCount();
    expect(result.ok).toBe(true);
    expect(result.value).toBe(2);
  });

  it("checks project existence correctly", () => {
    contract.setAuthorityContract("ST2TEST");
    const milestones: Milestone[] = [
      { desc: "Milestone 1", percent: 50, deadline: 100, status: "pending" },
      { desc: "Milestone 2", percent: 50, deadline: 200, status: "pending" }
    ];
    contract.createProject(
      "ExistingProject",
      milestones,
      10000,
      "freelance",
      2
    );
    const result = contract.checkProjectExistence("ExistingProject");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const result2 = contract.checkProjectExistence("NonExistent");
    expect(result2.ok).toBe(true);
    expect(result2.value).toBe(false);
  });

  it("rejects project creation with empty name", () => {
    contract.setAuthorityContract("ST2TEST");
    const milestones: Milestone[] = [
      { desc: "Milestone 1", percent: 50, deadline: 100, status: "pending" },
      { desc: "Milestone 2", percent: 50, deadline: 200, status: "pending" }
    ];
    const result = contract.createProject(
      "",
      milestones,
      10000,
      "freelance",
      2
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_PROJECT_NAME);
  });

  it("rejects project creation with max projects exceeded", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.state.maxProjects = 1;
    const milestones1: Milestone[] = [
      { desc: "M1", percent: 100, deadline: 100, status: "pending" }
    ];
    const milestones2: Milestone[] = [
      { desc: "M1", percent: 100, deadline: 100, status: "pending" }
    ];
    contract.createProject(
      "Project1",
      milestones1,
      10000,
      "freelance",
      1
    );
    const result = contract.createProject(
      "Project2",
      milestones2,
      20000,
      "crowdfund",
      1
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_MAX_PROJECTS_EXCEEDED);
  });

  it("sets authority contract successfully", () => {
    const result = contract.setAuthorityContract("ST2TEST");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.authorityContract).toBe("ST2TEST");
  });

  it("rejects invalid authority contract", () => {
    const result = contract.setAuthorityContract("SP000000000000000000002Q6VF78");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(false);
  });
});