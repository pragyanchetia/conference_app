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
import { toast } from "../ui/use-toast";
import { Input } from "../ui/input";
import { broadcastDataSync } from "@/lib/share-meeting";

const formSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, { message: "Room name is required!" })
    .max(80, { message: "Room name must be under 80 characters." }),
  description: z
    .string()
    .trim()
    .max(500, { message: "Description must be under 500 characters." })
    .optional()
    .default(""),
});

const CreateRoomForm = () => {
  const router = useRouter();

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: "",
      description: "",
    },
  });

  const isLoading = form.formState.isSubmitting;

  const onSubmit = async (values: z.infer<typeof formSchema>) => {
    try {
      await axios.post("/api/room", values);
      toast({ description: "Room created." });
      form.reset();
      broadcastDataSync({ type: "rooms-changed" });
      router.refresh();
    } catch (error: any) {
      toast({ description: error?.response?.data?.message || "Could not create the room." });
    }
  };

  return (
    <div className="rounded-xl border border-white/5 bg-dark-1 p-5">
      <h2 className="mb-4 text-lg font-bold text-white">Create a Room</h2>
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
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
                    className="border-white/10 bg-dark-3 text-white placeholder:text-slate-400 focus-visible:ring-1 focus-visible:ring-sky-400"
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
                    className="border-white/10 bg-dark-3 text-white placeholder:text-slate-400 focus-visible:ring-1 focus-visible:ring-sky-400"
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <Button
            type="submit"
            className="w-full bg-sky-400 font-semibold text-slate-950 hover:bg-sky-500"
            disabled={isLoading}
          >
            {isLoading ? "Creating..." : "Create Room"}
          </Button>
        </form>
      </Form>
    </div>
  );
};

export default CreateRoomForm;
