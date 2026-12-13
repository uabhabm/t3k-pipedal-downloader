import { api } from '../api.ts';
import type { Job } from '../types.ts';

interface Props {
  jobs: Job[];
  onChanged: () => void;
}

const STATUS_LABEL: Record<Job['status'], string> = {
  queued: 'Queued',
  running: 'Downloading',
  done: 'Installed',
  error: 'Failed',
  cancelled: 'Cancelled',
};

export function JobsPanel({ jobs, onChanged }: Props) {
  if (jobs.length === 0) return null;
  const hasFinished = jobs.some((j) => j.status !== 'queued' && j.status !== 'running');

  return (
    <aside className="jobs-panel">
      <div className="jobs-header">
        <strong>Downloads</strong>
        {hasFinished && (
          <button className="link" onClick={() => api.clearJobs().then(onChanged)}>
            Clear finished
          </button>
        )}
      </div>
      <ul>
        {jobs.map((job) => {
          const percent = job.total > 0 ? Math.round((job.completed / job.total) * 100) : 0;
          const active = job.status === 'queued' || job.status === 'running';
          return (
            <li key={job.id} className={`job ${job.status}`}>
              <div className="job-row">
                <span className="job-title" title={job.title}>
                  {job.title}
                </span>
                <span className="job-status">
                  {STATUS_LABEL[job.status]}
                  {job.total > 0 && ` ${job.completed}/${job.total}`}
                </span>
                {active && (
                  <button className="link" onClick={() => api.cancelJob(job.id).then(onChanged)}>
                    Cancel
                  </button>
                )}
              </div>
              {job.status === 'running' && (
                <>
                  <div className="progress">
                    <div style={{ width: `${percent}%` }} />
                  </div>
                  <div className="muted tiny job-current">{job.current}</div>
                </>
              )}
              {job.status === 'error' && <div className="job-error">{job.error}</div>}
              {job.status === 'done' && job.folder && <div className="muted tiny job-current">{job.folder}</div>}
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
