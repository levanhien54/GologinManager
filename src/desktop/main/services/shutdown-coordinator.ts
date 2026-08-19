export interface BeforeQuitEvent {
  preventDefault: () => void;
}

export interface ShutdownCoordinatorDependencies {
  suspendAuthOperations: () => void;
  resumeAuthOperations: () => void;
  waitForAuthOperations: () => Promise<void>;
  waitForPendingSessionStops: () => Promise<void>;
  stopAllSessions: () => Promise<void>;
  suspendLaunches: () => void;
  resumeLaunches: () => void;
  quit: () => void;
  reportFailure: () => void;
}

export function createBeforeQuitHandler(
  dependencies: ShutdownCoordinatorDependencies,
): (event: BeforeQuitEvent) => void {
  let shutdownInProgress = false;
  let shutdownApproved = false;

  return (event) => {
    if (shutdownApproved) return;
    event.preventDefault();
    if (shutdownInProgress) return;

    shutdownInProgress = true;
    dependencies.suspendAuthOperations();
    dependencies.suspendLaunches();
    void dependencies.waitForAuthOperations()
      .then(() => dependencies.waitForPendingSessionStops())
      .then(() => dependencies.stopAllSessions())
      .then(() => {
        shutdownApproved = true;
        dependencies.quit();
      })
      .catch(() => {
        shutdownInProgress = false;
        dependencies.resumeAuthOperations();
        dependencies.resumeLaunches();
        dependencies.reportFailure();
      });
  };
}
