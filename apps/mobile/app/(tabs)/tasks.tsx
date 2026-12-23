import { TasksScreen } from '../../src/tasks/TasksScreen.tsx';

/** Hidden tab reached from More > Tasks: inside the tab shell, so the Rakhal header and the bottom bar stay. */
export default function TasksRoute() {
  return <TasksScreen />;
}
