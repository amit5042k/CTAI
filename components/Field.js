import { cloneElement, useId } from "react";

// A form field with its name. The two are linked, so a tap on the name
// selects the field and screen readers can say what it is for.
// Takes exactly one <input> or <select>.
export default function Field({ label, className, children }) {
  const id = useId();
  return (
    <div className={className}>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      {cloneElement(children, { id })}
    </div>
  );
}
