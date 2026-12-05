<?php
use App\Http\Controllers\Api\V1\AuthController;
use App\Http\Controllers\Api\V1\CustomerController;
use App\Http\Controllers\Api\V1\CustomerProductPriceController;
use App\Http\Controllers\Api\V1\ProductController;
use App\Http\Controllers\Api\V1\SupplierController;
use App\Http\Controllers\Api\V1\PurchaseOrderController;
use App\Http\Controllers\Api\V1\OrderController;
use App\Http\Controllers\Api\V1\JarController;
use Illuminate\Support\Facades\Route;
Route::prefix('v1')->group(function (): void {
    Route::post('/auth/login',[AuthController::class,'login'])->middleware('throttle:login');
    Route::middleware('auth:sanctum')->group(function (): void {
        Route::get('/auth/me',[AuthController::class,'me']);
        Route::post('/auth/logout',[AuthController::class,'logout']);

        Route::get('/customers',[CustomerController::class,'index'])->middleware('permission:customers.view');
        Route::post('/customers',[CustomerController::class,'store'])->middleware('permission:customers.create');
        Route::get('/customers/{customer}',[CustomerController::class,'show'])->middleware('permission:customers.view');
        Route::patch('/customers/{customer}',[CustomerController::class,'update'])->middleware('permission:customers.update');
        Route::put('/customers/{customer}/product-prices/{product}',[CustomerProductPriceController::class,'upsert'])->middleware('permission:customers.update');

        Route::get('/products',[ProductController::class,'index'])->middleware('permission:products.view');
        Route::post('/products',[ProductController::class,'store'])->middleware('permission:products.create');
        Route::get('/products/{product}',[ProductController::class,'show'])->middleware('permission:products.view');
        Route::patch('/products/{product}',[ProductController::class,'update'])->middleware('permission:products.update');

        Route::get('/suppliers',[SupplierController::class,'index'])->middleware('permission:purchases.view');
        Route::post('/suppliers',[SupplierController::class,'store'])->middleware('permission:purchases.create');
        Route::get('/suppliers/{supplier}',[SupplierController::class,'show'])->middleware('permission:purchases.view');
        Route::patch('/suppliers/{supplier}',[SupplierController::class,'update'])->middleware('permission:purchases.create');
        Route::get('/purchases/orders',[PurchaseOrderController::class,'index'])->middleware('permission:purchases.view');
        Route::post('/purchases/orders',[PurchaseOrderController::class,'store'])->middleware('permission:purchases.create');
        Route::get('/purchases/orders/{purchaseOrder}',[PurchaseOrderController::class,'show'])->middleware('permission:purchases.view');
        Route::post('/purchases/orders/{purchaseOrder}/approve',[PurchaseOrderController::class,'approve'])->middleware('permission:purchases.create');
        Route::post('/purchases/orders/{purchaseOrder}/receipts',[PurchaseOrderController::class,'receive'])->middleware('permission:purchases.receive');

        Route::get('/orders',[OrderController::class,'index'])->middleware('permission:orders.view');
        Route::post('/orders',[OrderController::class,'store'])->middleware('permission:orders.create');
        Route::get('/orders/{order}',[OrderController::class,'show'])->middleware('permission:orders.view');
        Route::post('/orders/{order}/confirm',[OrderController::class,'confirm'])->middleware('permission:orders.confirm');
        Route::post('/orders/{order}/cancel',[OrderController::class,'cancel'])->middleware('permission:orders.cancel');

        Route::get('/jars/types',[JarController::class,'types'])->middleware('permission:jars.view');
        Route::get('/jars/balances',[JarController::class,'balances'])->middleware('permission:jars.view');
        Route::get('/jars/movements',[JarController::class,'movements'])->middleware('permission:jars.view');
        Route::post('/jars/transfers',[JarController::class,'transfer'])->middleware('permission:jars.transfer');
    });
});