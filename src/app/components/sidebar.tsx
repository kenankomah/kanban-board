import { useContext } from "react";
import { ProjectsData } from "../layout";

function Sidebar() {
  const { projects, setProjects } = useContext(ProjectsData);
  console.log("sidebar projects", projects);

  return (
    <div>
      <nav>
        <ul>
          <li> {projects[0].name}</li>
          <li>Market Plan</li>
          <li>Roadmap</li>
        </ul>
      </nav>
    </div>
  );
}

export default Sidebar;
