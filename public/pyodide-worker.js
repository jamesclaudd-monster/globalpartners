import { loadPyodide } from
  "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/pyodide.mjs";

let pyodide;

async function initialize() {
  try {
    pyodide = await loadPyodide({
      indexURL:
        "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/"
    });

    self.postMessage({ type: "ready" });
  } catch (error) {
    self.postMessage({
      type: "error",
      error: String(error)
    });
  }
}

self.onmessage = async (event) => {
  const { code, input = "" } = event.data;

  let stdout = "";
  let stderr = "";
  let exitCode = 0;

  const maxOutput = 50000;
  const inputBytes = new TextEncoder().encode(input);
  let inputSent = false;

  const stdoutDecoder = new TextDecoder();
  const stderrDecoder = new TextDecoder();

  try {
    pyodide.setStdout({
      write: (buffer) => {
        stdout += stdoutDecoder.decode(buffer, {
          stream: true
        });

        stdout = stdout.slice(0, maxOutput);
        return buffer.length;
      }
    });

    pyodide.setStderr({
      write: (buffer) => {
        stderr += stderrDecoder.decode(buffer, {
          stream: true
        });

        stderr = stderr.slice(0, maxOutput);
        return buffer.length;
      }
    });

    pyodide.setStdin({
      stdin: () => {
        if (inputSent || !inputBytes.length) {
          return null;
        }

        inputSent = true;
        return inputBytes;
      }
    });

    const result = await pyodide.runPythonAsync(code);

    if (result && typeof result.destroy === "function") {
      result.destroy();
    }

  } catch (error) {
    stderr += String(error);
    exitCode = 1;
  }

  stdout += stdoutDecoder.decode();
  stderr += stderrDecoder.decode();

  self.postMessage({
    type: "result",
    stdout: stdout.slice(0, maxOutput),
    stderr: stderr.slice(0, maxOutput),
    exitCode
  });
};

initialize();