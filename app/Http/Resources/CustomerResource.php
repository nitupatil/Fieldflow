<?php
namespace App\Http\Resources;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
class CustomerResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id'=>$this->id,'code'=>$this->code,'name'=>$this->name,'customer_type'=>$this->customer_type,
            'phone'=>$this->phone,'whatsapp_phone'=>$this->whatsapp_phone,'email'=>$this->email,
            'gstin'=>$this->gstin,'status'=>$this->status,'notes'=>$this->notes,
            'addresses'=>CustomerAddressResource::collection($this->whenLoaded('addresses')),
            'created_at'=>$this->created_at,
        ];
    }
}