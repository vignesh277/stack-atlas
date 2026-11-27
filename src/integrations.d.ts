declare module "*?raw" {
  const source: string;
  export default source;
}
declare module "virtual:atlas-canvas" {
  export const FlowCanvas: typeof import("./GraphView").Picture &
    React.ComponentType<
      import("./GraphView").GraphProps & {
        onConnect?: (a: string, b: string) => void;
      }
    >;
}
declare module "react-dom/client" {
  export function createRoot(container: HTMLElement): {
    render(element: React.ReactNode): void;
  };
}
