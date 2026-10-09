// Shared edit chain used by process 3 (r16 → r17 → r18 → r19 → r14) and process 5 (r26 → r27 → r28 → r29 → r30):
// [model_3 expand]~ → [model_4 select] → [model_4 translate]~ → [model_7 modify]~
import { useEffect, useState } from "react";
import { api } from "../api";
import type { EditType } from "../../shared/types";
import { EditTypeChips, Prose, Step, useStep } from "./ui";

export interface EditTrace {
  request: string;
  edit: string; // r17 / r27
  editType: EditType; // r18 / r28
  instruction: string; // r19 / r29
}

export function EditPipeline(props: {
  image: string;
  /** The human request (r16) or selected idea (r26). A new value triggers the chain. */
  request: string | null;
  runId: number;
  ids: { edit: string; type: string; instruction: string; out: string };
  onResult: (svg: string, trace: EditTrace) => void;
}) {
  const [edit, setEdit] = useState("");
  const [editType, setEditType] = useState<EditType>();
  const [instruction, setInstruction] = useState("");
  const sExpand = useStep(api.model3ExpandEdit);
  const sSelect = useStep(api.model4SelectEditType);
  const sTranslate = useStep(api.model4TranslateEdit);
  const sModify = useStep(api.model7Modify);

  const fromExpand = async (image: string, request: string) => {
    setEdit(""); setEditType(undefined); setInstruction("");
    sSelect.reset(); sTranslate.reset(); sModify.reset();
    const e = await sExpand.run(image, request);
    setEdit(e);
    await fromSelect(image, request, e);
  };
  const fromSelect = async (image: string, request: string, e: string) => {
    const t = await sSelect.run(image, e);
    setEditType(t);
    await fromTranslate(image, request, e, t);
  };
  const fromTranslate = async (image: string, request: string, e: string, t: EditType) => {
    const ins = await sTranslate.run({ image, edit: e, editType: t });
    setInstruction(ins);
    await fromModify(image, request, e, t, ins);
  };
  const fromModify = async (image: string, request: string, e: string, t: EditType, ins: string) => {
    const out = await sModify.run({ image, editType: t, instruction: ins });
    props.onResult(out, { request, edit: e, editType: t, instruction: ins });
  };

  // The image the chain started from is captured so retries operate on the same input.
  const [base, setBase] = useState(props.image);
  useEffect(() => {
    if (!props.request) return;
    setBase(props.image);
    fromExpand(props.image, props.request).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.runId]);

  if (!props.request) return null;
  const req = props.request;
  return (
    <div className="pipeline">
      <Step op="[model_3 expand]" generative title="Elaborate the edit" produces={props.ids.edit} status={sExpand.status} error={sExpand.error}
        onRetry={() => fromExpand(base, req).catch(() => {})}>
        {edit && <Prose text={edit} />}
      </Step>
      <Step op="[model_4 select]" title="Classify the edit" produces={props.ids.type} status={sSelect.status} error={sSelect.error}
        onRetry={edit ? () => fromSelect(base, req, edit).catch(() => {}) : undefined}>
        {sSelect.status !== "idle" && <EditTypeChips value={editType} />}
      </Step>
      <Step op="[model_4 translate]" generative title="Editor instruction" produces={props.ids.instruction} status={sTranslate.status} error={sTranslate.error}
        onRetry={edit && editType ? () => fromTranslate(base, req, edit, editType).catch(() => {}) : undefined}>
        {instruction && <p className="mono">{instruction}</p>}
      </Step>
      <Step op="[model_7 modify]" generative title="Apply the edit" produces={props.ids.out} status={sModify.status} error={sModify.error}
        onRetry={instruction && editType ? () => fromModify(base, req, edit, editType, instruction).catch(() => {}) : undefined} />
    </div>
  );
}
