import { createElement, type ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { replaceServerActions } from "./form-dialog";

type Props = { action: (data: FormData) => void | Promise<void>; children?: ReactElement };
function ClientBuilder(_props: Props) { return null; }

describe("FormDialog server action wrapping", () => {
  it("leaves a client component action prop to useFormDialogAction", () => {
    const action = vi.fn(async () => {});
    const wrapAction = vi.fn((serverAction: Props["action"]) => serverAction);
    const element = createElement(ClientBuilder, { action });

    const result = replaceServerActions(element, wrapAction);
    const rendered = result.children[0] as ReactElement<Props>;

    expect(result.found).toBe(false);
    expect(rendered.props.action).toBe(action);
    expect(wrapAction).not.toHaveBeenCalled();
  });

  it("wraps server actions attached directly to native forms", () => {
    const action = vi.fn(async () => {});
    const wrapped = vi.fn(async (data: FormData) => action(data));
    const wrapAction = vi.fn(() => wrapped);

    const result = replaceServerActions(createElement("form", { action }), wrapAction);
    const rendered = result.children[0] as ReactElement<{ action: typeof wrapped }>;

    expect(result.found).toBe(true);
    expect(wrapAction).toHaveBeenCalledOnce();
    expect(rendered.props.action).toBe(wrapped);
  });

  it("wraps nested native form actions without wrapping their client parent props", () => {
    const action = vi.fn(async () => {});
    const wrapped = vi.fn(async (data: FormData) => action(data));
    const wrapAction = vi.fn(() => wrapped);
    const element = createElement(ClientBuilder, {
      action,
      children: createElement("form", { action }),
    });

    const result = replaceServerActions(element, wrapAction);
    const rendered = result.children[0] as ReactElement<Props & { children: ReactElement }>;

    expect(result.found).toBe(true);
    expect(rendered.props.action).toBe(action);
    expect(rendered.props.children.props.action).toBe(wrapped);
    expect(wrapAction).toHaveBeenCalledOnce();
  });

  it("wraps native submit controls that declare formAction", () => {
    const action = vi.fn(async () => {});
    const wrapped = vi.fn(async (data: FormData) => action(data));
    const wrapAction = vi.fn(() => wrapped);

    const result = replaceServerActions(createElement("button", { formAction: action }), wrapAction);
    const rendered = result.children[0] as ReactElement<{ formAction: typeof wrapped }>;

    expect(result.found).toBe(true);
    expect(rendered.props.formAction).toBe(wrapped);
  });
});
