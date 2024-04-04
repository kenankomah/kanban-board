import { useContext } from "react";
import { ProjectsData } from "../layout";

function Sidebar() {
  const { projects, setProjects } = useContext(ProjectsData);
  console.log("sidebar projects", projects);

  return (
    <div>
      <nav>
        <ul>
          {projects.boards.map((project: any) => (
            <li key={project.name}>{project.name}</li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

export default Sidebar;
