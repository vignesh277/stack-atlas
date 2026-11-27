import app from "../../reliability-lab/app.py?raw";
import compose from "../../reliability-lab/compose.yaml?raw";
import dockerfile from "../../reliability-lab/Dockerfile?raw";
import load from "../../reliability-lab/load.py?raw";
import guide from "../../reliability-lab/README.md?raw";
import requirements from "../../reliability-lab/requirements.txt?raw";

const files = {
  "app.py": app,
  "compose.yaml": compose,
  Dockerfile: dockerfile,
  "load.py": load,
  "README.md": guide,
  "requirements.txt": requirements,
};
const source = `import json
from pathlib import Path

files = json.loads(${JSON.stringify(JSON.stringify(files))})
destination = Path("reliability-lab")
destination.mkdir()
for name, content in files.items():
    (destination / name).write_bytes(content.encode("utf-8"))
print("Created reliability-lab. Open reliability-lab/README.md to begin.")
`;

export function ProjectDownload() {
  return (
    <div className="projectDownload">
      <h3>Run the lab locally</h3>
      <p>The download includes the service, Compose setup, paced load generator and a lab guide. Use it with Python 3 and Docker Compose.</p>
      <a
        className="readingLink"
        href={`data:text/plain;charset=utf-8,${encodeURIComponent(source)}`}
        download="create-reliability-lab.py"
      >
        Download the lab files
      </a>
      <ol>
        <li>Run <code>python3 create-reliability-lab.py</code> in a folder where you want to create the lab.</li>
        <li>Open <code>reliability-lab/README.md</code> to start the stack, run the five load profiles and review the results.</li>
      </ol>
    </div>
  );
}
