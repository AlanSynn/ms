import { AppWorkspaceShell } from "./components/AppWorkspaceShell";
import { useMotionCraftAppController } from "./hooks/useMotionCraftAppController";

const App = () => {
  const workspaceProps = useMotionCraftAppController();

  return <AppWorkspaceShell {...workspaceProps} />;
};

export default App;
