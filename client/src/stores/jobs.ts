import { create } from "zustand";
import type { Job } from "../api/types";

interface JobState {
  jobs: Record<string, Job>;
  setJob: (job: Job) => void;
  setJobs: (jobs: Record<string, Job>) => void;
}

export const useJobStore = create<JobState>((set) => ({
  jobs: {},
  setJob: (job) =>
    set((state) => ({
      jobs: { ...state.jobs, [job.id]: job },
    })),
  setJobs: (jobs) => set({ jobs }),
}));
