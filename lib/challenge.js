export const description = `Design a Python algorithm or small AI model that maps text to a deterministic hash or feature representation. Explain your design, output format, reproducibility, limitations, and trade-offs in code comments. Include a runnable demonstration and document the workload you use to measure performance. Aim for accuracy, speed, memory efficiency, and maintainable code. There is no predefined expected output. The organizer reviews submissions and compares equivalent workloads; a quick program that does no meaningful work is not a winning solution. Do not claim cryptographic security or collision resistance without evidence.`;
export const starter = `# Develop your own solution here.\n# Include a runnable demonstration and explain your approach.\n\n`;
export function scoreReview({accuracy,speed,memory,quality}) {
 const values=[accuracy,speed,memory,quality];
 if(!values.every(v=>Number.isInteger(v)&&v>=0&&v<=100)) throw new Error('Scores must be integers from 0 to 100.');
 return (40*accuracy+25*speed+15*memory+20*quality)/100;
}
