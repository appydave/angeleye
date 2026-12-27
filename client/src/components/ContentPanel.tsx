import { useNav } from '../contexts/NavContext.js';
import ObserverView from '../views/ObserverView.js';
import OrganiserView from '../views/OrganiserView.js';
import SettingsView from '../views/SettingsView.js';
import MockupsView from '../views/MockupsView.js';
import WorkflowsView from '../views/WorkflowsView.js';
import InspectorView from '../views/InspectorView.js';
import CampaignDashboardView from '../views/CampaignDashboardView.js';
import CampaignInfographicView from '../views/CampaignInfographicView.js';
import DiagnosticsView from '../views/DiagnosticsView.js';
import JobsView from '../views/JobsView.js';
import WatchersView from '../views/WatchersView.js';
import FindView from '../views/FindView.js';

const viewMap: Record<string, React.ComponentType> = {
  find: FindView,
  observer: ObserverView,
  organiser: OrganiserView,
  workflows: WorkflowsView,
  inspector: InspectorView,
  settings: SettingsView,
  mockups: MockupsView,
  dashboard: CampaignDashboardView,
  infographic: CampaignInfographicView,
  diagnostics: DiagnosticsView,
  jobs: JobsView,
  watchers: WatchersView,
};

export default function ContentPanel() {
  const { activeView } = useNav();
  const View = viewMap[activeView] ?? viewMap['observer'];
  return (
    <main className="flex-1 overflow-hidden bg-background flex flex-col">
      <View />
    </main>
  );
}
