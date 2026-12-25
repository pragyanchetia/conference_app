"use client";

import * as z from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import axios from "axios";
import { useRouter } from "next/navigation";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { toast } from "../ui/use-toast";
import { roomType } from "../data-for-lists/data-list";
import { broadcastDataSync } from "@/lib/share-meeting";

const formSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, { message: "Name is required!" })
    .max(80, { message: "Name must be under 80 characters." }),
  description: z
    .string()
    .trim()
    .max(500, { message: "Description must be under 500 characters." })
    .optional()
    .default(""),
});

const UpdateRoomForm = ({
  room,
  onSuccess,
}: {
  room: roomType;
  onSuccess?: () => void;
}) => {
  const router = useRouter();

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: room.name || "",
      description: room.description || "",
    },
  });

  const isLoading = form.formState.isSubmitting;

  const onSubmit = async (values: z.infer<typeof formSchema>) => {
    try {
      await axios.put("/api/room?update=update-details", {
        id: room.id,
        name: values.name,
        description: values.description ?? "",
      });
      toast({ description: "Room details updated." });
      broadcastDataSync({ type: "room-updated", roomId: room.id });
      router.refresh();
      onSuccess?.();
    } catch (error: any) {
      toast({ description: error?.response?.data?.message || "Could not update the room." });
    }
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 pt-2">
        <FormField
          control={form.control}
          name="name"
          render={({ field }) => (
            <FormItem>
              <FormLabel className="text-xs font-bold uppercase text-slate-300">
                Room Name
              </FormLabel>
              <FormControl>
                <Input
                  disabled={isLoading}
                  className="border-white/10 bg-dark-3 text-white focus-visible:ring-1 focus-visible:ring-sky-400"
                  {...field}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="description"
          render={({ field }) => (
            <FormItem>
              <FormLabel className="text-xs font-bold uppercase text-slate-300">
                Room Description <span className="font-normal lowercase text-slate-400">(optional)</span>
              </FormLabel>
              <FormControl>
                <Input
                  disabled={isLoading}
                  className="border-white/10 bg-dark-3 text-white focus-visible:ring-1 focus-visible:ring-sky-400"
                  {...field}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <div className="flex justify-end pt-2">
          <Button
            type="submit"
            className="bg-sky-400 font-semibold text-slate-950 hover:bg-sky-500"
            disabled={isLoading}
          >
            {isLoading ? "Saving..." : "Save Changes"}
          </Button>
        </div>
      </form>
    </Form>
  );
};

export default UpdateRoomForm;
