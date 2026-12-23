import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import Image from "next/image";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { MeetingModalProps } from "./data-for-lists/data-list";

const MeetingModal = ({
  isOpen,
  onClose,
  title,
  className,
  children,
  handleClick,
  buttonText,
  buttonDisabled,
  image,
  buttonIcon,
  hidePrimaryButton,
}: MeetingModalProps) => {
  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="flex w-full max-w-[520px] flex-col gap-6 border border-white/10 bg-dark-1 px-6 py-8 text-white">
        <div className="flex flex-col gap-5">
          {image && (
            <div className="flex justify-center">
              <Image src={image} alt="status icon" width={68} height={68} />
            </div>
          )}
          <DialogTitle className={cn("text-2xl font-bold leading-snug text-white", className)}>
            {title}
          </DialogTitle>

          {children}
          {!hidePrimaryButton && (
            <Button
              disabled={buttonDisabled}
              className="bg-sky-400 font-semibold text-dark-2 hover:bg-sky-500 focus-visible:ring-0 focus-visible:ring-offset-0"
              onClick={handleClick}
            >
              {buttonIcon && (
                <Image src={buttonIcon} alt="button icon" width={14} height={14} className="mr-2" />
              )}
              {buttonText || "Schedule Meeting"}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default MeetingModal;
