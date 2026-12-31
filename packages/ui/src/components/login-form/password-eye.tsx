import Visibility from "@mui/icons-material/Visibility";
import VisibilityOff from "@mui/icons-material/VisibilityOff";
import { IconButton, InputAdornment } from "@mui/material";

export type PasswordEyeProps = {
  isOpen: boolean;
  label: string;
  isDisabled: boolean;
  onToggle: () => void;
};

export const PasswordEye = ({ isOpen, label, isDisabled, onToggle }: PasswordEyeProps) => (
  <InputAdornment position="end">
    <IconButton size="large" onClick={onToggle} edge="end" disabled={isDisabled} aria-label={label}>
      {isOpen ? <VisibilityOff /> : <Visibility />}
    </IconButton>
  </InputAdornment>
);
